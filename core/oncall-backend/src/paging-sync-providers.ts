import {
  createOwnedRegistry,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import {
  compareRegistryEntries,
  resolveText,
  runConnectionTest,
  type ConnectionTestResult,
} from "@checkstack/common";
import type {
  ExternalPageLink,
  PageSyncEvent,
  PageSyncPage,
  PagingSyncCapabilities,
  PagingSyncInbound,
  PagingSyncProvider,
  PagingSyncService,
} from "@checkstack/oncall-backend-api";
import { collectPages } from "./providers";
import {
  resolveProviderConfig,
  type ProviderConnections,
} from "./provider-connections";
import { pagingSyncProviderShapeIssue } from "./provider-shape";

/** What oncall's own code calls on a registered paging-sync provider. */
export interface PagingSyncProviderHandle {
  /** The qualified id (`<pluginId>.<id>`), stored on every target. */
  id: string;
  ownerPluginId: string;
  definition: PagingSyncProvider;
  capabilities: PagingSyncCapabilities;
  test(args: { connectionId: string }): Promise<ConnectionTestResult>;
  listServices(args: { connectionId: string }): Promise<PagingSyncService[]>;
  syncPage(args: {
    connectionId: string;
    page: PageSyncPage;
    event: PageSyncEvent;
    link: ExternalPageLink | null;
    externalServiceId: string | null;
    idempotencyKey: string;
  }): Promise<ExternalPageLink | null>;
}

export interface PagingSyncProviderRegistry {
  register(args: {
    owner: { pluginId: string };
    provider: PagingSyncProvider;
  }): void;
  get(id: string): PagingSyncProviderHandle | undefined;
  /** Every provider, ordered by `order`, then label. */
  list(): PagingSyncProviderHandle[];
  ids(): string[];
}

export function createPagingSyncProviderRegistry({
  connections,
  createInbound,
}: {
  connections: ProviderConnections;
  /** The callbacks bound to one provider (its qualified id), handed to `bindInbound`. */
  createInbound: (args: { providerId: string }) => PagingSyncInbound;
}): PagingSyncProviderRegistry {
  const registry = createOwnedRegistry<PagingSyncProvider>({
    name: "oncall.pagingSyncProvider",
    idMode: "prefix",
    validate: ({ definition, id }) => {
      const issue = pagingSyncProviderShapeIssue({ provider: definition });
      if (issue) throw new Error(`Paging-sync provider "${id}" ${issue}.`);
      enforceConfigBounds({
        label: `paging-sync-provider:${id}`,
        schema: definition.config.schema,
      });
    },
  });

  const handles = new Map<string, PagingSyncProviderHandle>();
  const handleOf = ({
    id,
    ownerPluginId,
    definition,
  }: {
    id: string;
    ownerPluginId: string;
    definition: PagingSyncProvider;
  }): PagingSyncProviderHandle => {
    const label = resolveText(definition.label);
    const configOf = ({
      connectionId,
    }: {
      connectionId: string;
    }): Promise<unknown> =>
      resolveProviderConfig({
        connections,
        connectionId,
        providerId: id,
        providerLabel: label,
        config: definition.config,
      });
    return {
      id,
      ownerPluginId,
      definition,
      capabilities: definition.capabilities,
      test: ({ connectionId }) =>
        runConnectionTest({
          test: async () =>
            definition.testConnection({ config: await configOf({ connectionId }) }),
        }),
      listServices: async ({ connectionId }) => {
        const { listServices } = definition;
        if (!listServices) {
          throw new Error(
            `The paging-sync provider "${id}" does not list services.`,
          );
        }
        const config = await configOf({ connectionId });
        return collectPages({
          what: "services",
          fetchPage: async ({ cursor }) => {
            const page = await listServices.call(definition, {
              config,
              cursor,
            });
            return { items: page.services, nextCursor: page.nextCursor };
          },
        });
      },
      syncPage: async ({ connectionId, ...args }) =>
        definition.syncPage({
          ...args,
          config: await configOf({ connectionId }),
        }),
    };
  };

  const get = (id: string): PagingSyncProviderHandle | undefined => {
    const entry = registry.getEntry(id);
    if (!entry) {
      handles.delete(id);
      return undefined;
    }
    let handle = handles.get(id);
    if (!handle || handle.definition !== entry.definition) {
      handle = handleOf({
        id: entry.id,
        ownerPluginId: entry.ownerPluginId,
        definition: entry.definition,
      });
      handles.set(id, handle);
    }
    return handle;
  };

  return {
    register: ({ owner, provider }) => {
      const entry = registry.register({ owner, definition: provider });
      try {
        provider.bindInbound?.({
          inbound: createInbound({ providerId: entry.id }),
        });
      } catch (error) {
        registry.unregister({ id: entry.id });
        throw error;
      }
    },
    get,
    list: () =>
      registry
        .ids()
        .map((id) => get(id))
        .filter(
          (handle): handle is PagingSyncProviderHandle => handle !== undefined,
        )
        .toSorted((a, b) =>
          compareRegistryEntries(
            { id: a.id, label: a.definition.label, order: a.definition.order },
            { id: b.id, label: b.definition.label, order: b.definition.order },
          ),
        ),
    ids: () => registry.ids().toSorted(),
  };
}
