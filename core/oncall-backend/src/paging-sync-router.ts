import { ORPCError } from "@orpc/server";
import { implementContract } from "@checkstack/backend-api";
import { extractErrorMessage, toRegistryMetaDto } from "@checkstack/common";
import {
  oncallContract,
  type PagingSyncTarget,
} from "@checkstack/oncall-common";
import type { ProviderConnections } from "./provider-connections";
import type { PagingSyncProviderRegistry } from "./paging-sync-providers";
import type { PagingSyncStore, SyncTargetRow } from "./paging-sync-store";

const os = implementContract(oncallContract);

const badRequest = (message: string): ORPCError<"BAD_REQUEST", undefined> =>
  new ORPCError("BAD_REQUEST", { message });

/** A provider failure shown to the person at the editor, not a server fault. */
const providerFailure = (error: unknown): ORPCError<"BAD_GATEWAY", undefined> =>
  new ORPCError("BAD_GATEWAY", {
    message: extractErrorMessage(
      error,
      "The paging-sync provider did not answer.",
    ),
  });

/** True for Postgres' unique violation (the target name index). */
function isUniqueViolation(error: unknown): boolean {
  const code = error as { code?: unknown; cause?: { code?: unknown } } | null;
  return code?.code === "23505" || code?.cause?.code === "23505";
}

export function targetDto({ row }: { row: SyncTargetRow }): PagingSyncTarget {
  return {
    id: row.id,
    name: row.name,
    providerId: row.providerId,
    connectionId: row.connectionRef,
    externalServiceId: row.externalServiceId,
    enabled: row.enabled,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Handlers of the paging-sync procedures (providers, connections, services, the
 * targets pages are mirrored to). Spread into the oncall router. The access
 * decision is declared on the contract (global policy manage).
 */
export function createPagingSyncHandlers({
  store,
  providers,
  connections,
}: {
  store: PagingSyncStore;
  providers: PagingSyncProviderRegistry;
  connections: ProviderConnections;
}) {
  const providerOrFail = ({ providerId }: { providerId: string }) => {
    const provider = providers.get(providerId);
    if (!provider) {
      throw badRequest(
        `The paging-sync provider "${providerId}" is not installed.`,
      );
    }
    return provider;
  };

  /** The connection must exist and be a connection of this provider. */
  const assertConnection = async ({
    providerId,
    connectionId,
  }: {
    providerId: string;
    connectionId: string;
  }): Promise<void> => {
    const connection = await connections.get({ connectionId });
    if (!connection || connection.providerId !== providerId) {
      throw badRequest("Pick a connection of this provider.");
    }
  };

  return {
    listPagingSyncProviders: os.listPagingSyncProviders.handler(async () =>
      providers.list().map((provider) => {
        const { id, label, description, icon, docsUrl } = toRegistryMetaDto({
          definition: provider.definition,
          id: provider.id,
        });
        return {
          id,
          label,
          ...(description === undefined ? {} : { description }),
          ...(icon === undefined ? {} : { icon }),
          ...(docsUrl === undefined ? {} : { docsUrl }),
          capabilities: {
            inbound: provider.capabilities.inbound,
            services: provider.capabilities.services,
          },
        };
      }),
    ),

    listPagingSyncConnections: os.listPagingSyncConnections.handler(
      async ({ input }) => {
        providerOrFail({ providerId: input.providerId });
        // The connection kind of a provider is the integration provider of the
        // same qualified id (`<pluginId>.<id>`).
        return connections.list({ integrationProviderId: input.providerId });
      },
    ),

    listPagingSyncServices: os.listPagingSyncServices.handler(
      async ({ input }) => {
        const provider = providerOrFail({ providerId: input.providerId });
        if (!provider.capabilities.services) {
          throw badRequest(
            `The paging-sync provider "${input.providerId}" does not list services.`,
          );
        }
        try {
          const services = await provider.listServices({
            connectionId: input.connectionId,
          });
          return services.map((service) => ({
            id: service.id,
            name: service.name,
            description: service.description ?? null,
            url: service.url ?? null,
          }));
        } catch (error) {
          throw providerFailure(error);
        }
      },
    ),

    testPagingSyncConnection: os.testPagingSyncConnection.handler(
      async ({ input }) =>
        providerOrFail({ providerId: input.providerId }).test({
          connectionId: input.connectionId,
        }),
    ),

    listPagingSyncTargets: os.listPagingSyncTargets.handler(async () => {
      const rows = await store.listTargets();
      return rows.map((row) => targetDto({ row }));
    }),

    createPagingSyncTarget: os.createPagingSyncTarget.handler(
      async ({ input }) => {
        providerOrFail({ providerId: input.providerId });
        await assertConnection({
          providerId: input.providerId,
          connectionId: input.connectionId,
        });
        try {
          const row = await store.createTarget({
            name: input.name,
            providerId: input.providerId,
            connectionRef: input.connectionId,
            externalServiceId: input.externalServiceId,
            enabled: input.enabled,
          });
          return targetDto({ row });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw badRequest(`A target named "${input.name}" already exists.`);
          }
          throw error;
        }
      },
    ),

    updatePagingSyncTarget: os.updatePagingSyncTarget.handler(
      async ({ input }) => {
        const existing = await store.getTarget({ id: input.id });
        if (!existing)
          throw new ORPCError("NOT_FOUND", { message: "Target not found." });
        if (input.connectionId !== undefined) {
          await assertConnection({
            providerId: existing.providerId,
            connectionId: input.connectionId,
          });
        }
        try {
          const row = await store.updateTarget({
            id: input.id,
            patch: {
              ...(input.name === undefined ? {} : { name: input.name }),
              ...(input.connectionId === undefined
                ? {}
                : { connectionRef: input.connectionId }),
              ...(input.externalServiceId === undefined
                ? {}
                : { externalServiceId: input.externalServiceId }),
              ...(input.enabled === undefined
                ? {}
                : { enabled: input.enabled }),
            },
          });
          if (!row)
            throw new ORPCError("NOT_FOUND", { message: "Target not found." });
          return targetDto({ row });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw badRequest(
              `A target named "${input.name ?? ""}" already exists.`,
            );
          }
          throw error;
        }
      },
    ),

    deletePagingSyncTarget: os.deletePagingSyncTarget.handler(
      async ({ input }) => ({
        success: await store.deleteTarget({ id: input.id }),
      }),
    ),
  };
}
