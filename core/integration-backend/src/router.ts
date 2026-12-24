import { ORPCError } from "@orpc/server";
import { z } from "zod";
import {
  type SafeDatabase,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import {
  countLabel,
  extractErrorMessage,
  runConnectionTest,
  type ConnectionTestResult,
  resolveOptionalText,
  resolveText,
  type Logger,
} from "@checkstack/common";
import { maskSecrets } from "@checkstack/secrets-common";
import {
  integrationContract,
  type GetConnectionOptionsInput,
  type ConnectionOptionOutput,
} from "@checkstack/integration-common";

import type { ErasedIntegrationProvider } from "./provider-types";
import type { IntegrationProviderRegistry } from "./provider-registry";
import type {
  ConnectionStore,
  ConnectionUsageContributor,
} from "@checkstack/integration-backend-api";
import { createFilterAccessibleIds } from "@checkstack/command-backend-api";
import { aggregateConnectionUsage } from "./connection-usage";
import { ConnectionNotFoundError, mergeConnectionUpdate } from "./connection-store";
import { buildConfigValidationErrorData } from "./connection-validation-error";
import { withTimeout } from "./with-timeout";
import * as schema from "./schema";

/**
 * Run a provider's `testConnection` and ALWAYS answer with a result. A thrown
 * provider error (possibly echoing a credential of `config`) becomes a failed
 * result whose message is masked against the config's string leaves.
 */
async function runProviderConnectionTest({
  provider,
  config,
}: {
  provider: ErasedIntegrationProvider;
  config: unknown;
}): Promise<ConnectionTestResult> {
  const { testConnection } = provider;
  if (!testConnection) {
    return {
      ok: true,
      message: "Provider does not support connection testing",
    };
  }
  return runConnectionTest({
    test: async () => {
      try {
        return await testConnection.call(provider, { config });
      } catch (error) {
        const values: string[] = [];
        collectStringLeaves(config, values);
        return {
          ok: false,
          message: maskSecrets({ text: extractErrorMessage(error), values }),
        };
      }
    },
  });
}

interface RouterDeps {
  db: SafeDatabase<typeof schema>;
  providerRegistry: IntegrationProviderRegistry;
  connectionStore: ConnectionStore;
  logger: Logger;
  /** The plugins that say what uses a connection. */
  listUsageContributors: () => readonly ConnectionUsageContributor[];
}

/**
 * Hard ceiling for resolving a connection's dynamic options. A provider's
 * resolver reaches out to a third-party system (Jira, Teams, Webex, ...); an
 * unreachable or hung integration must not stall the caller indefinitely. The
 * automation editor and the AI propose-time validator both await this path, so
 * without a ceiling an offline integration can wedge a whole chat turn in
 * "Thinking". Providers SHOULD also bound their own HTTP calls (they do), but
 * this is the provider-agnostic backstop. Slightly above the providers' own 10s
 * request budget so a provider's clearer error usually wins the race.
 */
const RESOLVE_OPTIONS_TIMEOUT_MS = 12_000;

/**
 * Integration router — connection management only. The legacy
 * subscription / event-listing / delivery-log endpoints were removed
 * when the platform moved to the Automation Platform model.
 */
export function createIntegrationRouter(deps: RouterDeps) {
  const { db, providerRegistry, connectionStore, logger, listUsageContributors } = deps;

  const os = implementContract(integrationContract);

  return os.router({
    // ─── Providers ───────────────────────────────────────────────────────

    listProviders: os.listProviders.handler(async () => {
      const providers = providerRegistry.getProviders();
      return providers.map((p) => ({
        qualifiedId: p.qualifiedId,
        displayName: resolveText(p.label),
        description: resolveOptionalText(p.description),
        icon: p.icon,
        ownerPluginId: p.ownerPluginId,
        usedBy: resolveOptionalText(p.usedBy) ?? "Automations",
        connectionSchema: providerRegistry.getProviderConnectionSchema(
          p.qualifiedId,
        ),
        documentation: p.documentation && {
          ...p.documentation,
          setupGuide: resolveOptionalText(p.documentation.setupGuide),
        },
      }));
    }),

    testProviderConnection: os.testProviderConnection.handler(
      async ({ input }) => {
        const { providerId, config } = input;

        const provider = providerRegistry.getProvider(providerId);
        if (!provider) {
          return { ok: false, message: "Provider not found" };
        }

        // Masks any credential the submitted config carries out of a thrown
        // provider error (same guard as the saved-connection path below).
        return runProviderConnectionTest({ provider, config });
      },
    ),

    // ─── Connections ─────────────────────────────────────────────────────

    listConnections: os.listConnections.handler(async ({ input }) => {
      const { providerId } = input;

      const provider = providerRegistry.getProvider(providerId);
      if (!provider) {
        throw notFound({ what: "Provider", id: providerId });
      }

      return connectionStore.listConnections(providerId);
    }),

    listConnectionSummaries: os.listConnectionSummaries.handler(
      async ({ input }) => {
        const { providerId } = input;
        const provider = providerRegistry.getProvider(providerId);
        // Unknown providers simply have no summaries to list;
        // this endpoint is non-admin and discovery-oriented, so it returns an
        // empty list rather than throwing the way the admin listConnections does.
        if (!provider) return [];
        const connections = await connectionStore.listConnections(providerId);
        return connections.map((connection) => ({
          id: connection.id,
          providerId: connection.providerId,
          name: connection.name,
        }));
      },
    ),

    getConnection: os.getConnection.handler(async ({ input }) => {
      const { id: connectionId } = input;
      const connection = await connectionStore.getConnection(connectionId);

      if (!connection) {
        throw notFound({ what: "Connection", id: connectionId });
      }

      return connection;
    }),

    getConnectionUsage: os.getConnectionUsage.handler(async ({ input, context }) => {
      const { id: connectionId } = input;
      if (!(await connectionStore.getConnection(connectionId))) {
        throw notFound({ what: "Connection", id: connectionId });
      }
      return aggregateConnectionUsage({
        contributors: listUsageContributors(),
        connectionId,
        filterReadableIds: createFilterAccessibleIds({
          user: context.user,
          auth: context.auth,
        }),
        onError: ({ contributorId, message }) =>
          logger.warn(`Connection usage source "${contributorId}" failed: ${message}`),
      });
    }),

    createConnection: os.createConnection.handler(async ({ input }) => {
      const { providerId, name, config } = input;

      const provider = providerRegistry.getProvider(providerId);
      if (!provider) {
        throw notFound({ what: "Provider", id: providerId });
      }

      const parseResult = provider.config.safeValidate(config);
      if (!parseResult.success) {
        // Attach the structured zod issues (field path + message) on the
        // error `data` so the frontend can surface each failure INLINE on the
        // offending connection field. The `code` discriminator lets the
        // client distinguish this from any other structured error payload.
        throw new ORPCError("BAD_REQUEST", {
          message: `Invalid connection config: ${parseResult.error.message}`,
          data: buildConfigValidationErrorData(parseResult.error),
        });
      }

      // `connectionSchema` is `Versioned<unknown>` once the provider leaves
      // the registry (the per-provider `TConnection` generic is erased), so
      // `safeValidate` yields `unknown`. The connection store stores configs
      // as `Record<string, unknown>`; this validated value is the provider's
      // own object config, so the narrowing cast is safe.
      const validatedConfig = parseResult.data as Record<string, unknown>;

      const connection = await connectionStore.createConnection({
        providerId,
        name,
        config: validatedConfig,
      });

      logger.info(`Created connection "${name}" for provider ${providerId}`);

      // Return the REDACTED preview (secret fields stripped) rather than
      // echoing the raw submitted config back — credentials must never
      // cross back to the browser, even on create.
      const redacted = await connectionStore.getConnection(connection.id);
      return {
        id: connection.id,
        providerId: connection.providerId,
        name: connection.name,
        configPreview: redacted?.configPreview ?? {},
        storedSecretFields: redacted?.storedSecretFields ?? [],
        createdAt: connection.createdAt,
        updatedAt: connection.updatedAt,
      };
    }),

    updateConnection: os.updateConnection.handler(async ({ input }) => {
      const { id: connectionId, updates } = input;

      // Validate the config the connection will END UP with (existing values
      // overlaid by the patch) against the provider's schema, exactly like
      // create does, so an invalid patch is a BAD_REQUEST and never stored.
      if (updates.config) {
        const existing =
          await connectionStore.getConnectionWithCredentials(connectionId);
        if (!existing) {
          throw notFound({ what: "Connection", id: connectionId });
        }
        const provider = providerRegistry.getProvider(existing.providerId);
        if (provider) {
          try {
            // A field that still holds its stored value may exceed a limit
            // tightened since it was saved; only the edit is judged.
            provider.config.validateUpdate({
              data: mergeConnectionUpdate({
                schema: provider.config.schema,
                existing: existing.config,
                patch: updates.config,
              }),
              stored: existing.config,
            });
          } catch (error) {
            if (!(error instanceof z.ZodError)) throw error;
            throw new ORPCError("BAD_REQUEST", {
              message: `Invalid connection config: ${error.message}`,
              data: buildConfigValidationErrorData(error),
            });
          }
        }
      }

      try {
        const connection = await connectionStore.updateConnection({
          connectionId,
          updates,
        });

        // Return the REDACTED preview rather than echoing the submitted
        // config - credentials must never cross back to the browser.
        const redacted = await connectionStore.getConnection(connection.id);
        return {
          id: connection.id,
          providerId: connection.providerId,
          name: connection.name,
          configPreview: redacted?.configPreview ?? {},
          storedSecretFields: redacted?.storedSecretFields ?? [],
          createdAt: connection.createdAt,
          updatedAt: connection.updatedAt,
        };
      } catch (error) {
        if (error instanceof ConnectionNotFoundError) {
          throw notFound({ what: "Connection", message: error.message });
        }
        throw error;
      }
    }),

    deleteConnection: os.deleteConnection.handler(async ({ input }) => {
      const { id: connectionId } = input;
      const deleted = await connectionStore.deleteConnection(connectionId);

      if (!deleted) {
        throw notFound({ what: "Connection", id: connectionId });
      }

      return { success: true };
    }),

    testConnection: os.testConnection.handler(async ({ input }) => {
      const { id: connectionId } = input;

      const connection = await connectionStore.getConnectionWithCredentials(
        connectionId,
      );
      if (!connection) {
        return { ok: false, message: "Connection not found" };
      }

      const provider = providerRegistry.getProvider(connection.providerId);
      if (!provider) {
        return { ok: false, message: "Provider not found" };
      }

      // The resolved connection config carries live credentials. A provider
      // error may echo a token (e.g. "401 with Bearer <token>"); the helper
      // masks it with a per-call set built from the config's string leaves.
      return runProviderConnectionTest({
        provider,
        config: connection.config,
      });
    }),

    // ─── One-time migration support ──────────────────────────────────────

    listLegacySubscriptions: os.listLegacySubscriptions.handler(async () => {
      const rows = await db.select().from(schema.webhookSubscriptions);
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description ?? undefined,
        providerId: row.providerId,
        providerConfig: row.providerConfig,
        eventId: row.eventId,
        systemFilter: row.systemFilter ?? undefined,
        enabled: row.enabled,
      }));
    }),

    // Admin connection editor path (gated by integration.manage).
    getConnectionOptions: os.getConnectionOptions.handler(({ input }) =>
      resolveOptions(input),
    ),

    // Non-admin / AI-author path (any authenticated principal), so automation
    // authors can resolve a field's valid values without integration.manage.
    // Identical resolution; only the access gate differs (see the contract).
    resolveConnectionOptions: os.resolveConnectionOptions.handler(({ input }) =>
      resolveOptions(input),
    ),
  });

  /**
   * Shared option resolution for both the admin (`getConnectionOptions`) and the
   * non-admin (`resolveConnectionOptions`) endpoints: look up the provider,
   * confirm it supports dynamic options, and run its resolver against the live
   * connection. Failures surface as a clear ORPCError.
   */
  async function resolveOptions(
    input: GetConnectionOptionsInput,
  ): Promise<ConnectionOptionOutput[]> {
    const { providerId, connectionId, resolverName, context } = input;
    logger.debug(
      `resolveOptions: providerId=${providerId}, connectionId=${connectionId}, resolverName=${resolverName}`,
    );

    const provider = providerRegistry.getProvider(providerId);
    if (!provider) {
      throw notFound({ what: "Provider", id: providerId });
    }
    if (!provider.getConnectionOptions) {
      throw new ORPCError("BAD_REQUEST", {
        message: `Provider ${providerId} does not support dynamic options`,
      });
    }

    try {
      const options = await withTimeout({
        promise: provider.getConnectionOptions({
          connectionId,
          resolverName,
          context,
          logger,
          providerId,
          getConnectionWithCredentials:
            connectionStore.getConnectionWithCredentials.bind(connectionStore),
        }),
        timeoutMs: RESOLVE_OPTIONS_TIMEOUT_MS,
        onTimeout: () =>
          new Error(
            `Timed out after ${RESOLVE_OPTIONS_TIMEOUT_MS}ms resolving options for "${resolverName}" — the ${providerId} integration may be unreachable.`,
          ),
      });
      logger.debug(
        `resolveOptions returned ${countLabel({ count: options.length, singular: "option" })} for ${resolverName}`,
      );
      return options;
    } catch (error) {
      logger.error(`Failed to resolve connection options: ${error}`);
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: extractErrorMessage(error, "Failed to fetch options"),
      });
    }
  }
}

/**
 * Collect every string leaf in a JSON-like value into `out`. Used to build
 * a per-call secret mask set from a resolved/submitted connection config so
 * a provider error echoing a credential can be redacted before it crosses
 * back to the browser. Mirrors the dispatch engine's run-secret capture.
 */
function collectStringLeaves(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const v of value) collectStringLeaves(v, out);
  } else if (value !== null && typeof value === "object") {
    for (const v of Object.values(value)) collectStringLeaves(v, out);
  }
}
