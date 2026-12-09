import { implement, ORPCError } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type Logger,
  type RpcContext,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import { maskSecrets } from "@checkstack/secrets-common";
import {
  integrationContract,
  type GetConnectionOptionsInput,
  type ConnectionOptionOutput,
} from "@checkstack/integration-common";

import type { IntegrationProviderRegistry } from "./provider-registry";
import {
  ConnectionNotFoundError,
  type ConnectionStore,
} from "./connection-store";
import { buildConfigValidationErrorData } from "./connection-validation-error";
import { withTimeout } from "./with-timeout";
import * as schema from "./schema";

interface RouterDeps {
  db: SafeDatabase<typeof schema>;
  providerRegistry: IntegrationProviderRegistry;
  connectionStore: ConnectionStore;
  logger: Logger;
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
  const { db, providerRegistry, connectionStore, logger } = deps;

  const os = implement(integrationContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
    // ─── Providers ───────────────────────────────────────────────────────

    listProviders: os.listProviders.handler(async () => {
      const providers = providerRegistry.getProviders();
      return providers.map((p) => ({
        qualifiedId: p.qualifiedId,
        displayName: p.displayName,
        description: p.description,
        icon: p.icon,
        ownerPluginId: p.ownerPluginId,
        hasConnectionSchema: !!p.connectionSchema,
        connectionSchema: p.connectionSchema
          ? providerRegistry.getProviderConnectionSchema(p.qualifiedId)
          : undefined,
        documentation: p.documentation,
      }));
    }),

    testProviderConnection: os.testProviderConnection.handler(
      async ({ input }) => {
        const { providerId, config } = input;

        const provider = providerRegistry.getProvider(providerId);
        if (!provider) {
          return { success: false, message: "Provider not found" };
        }

        if (!provider.testConnection) {
          return {
            success: true,
            message: "Provider does not support connection testing",
          };
        }

        try {
          const result = await provider.testConnection(config);
          return result;
        } catch (error) {
          // Mask any credential the submitted config carries out of the
          // provider error before returning (same guard as the saved-
          // connection testConnection path below).
          const values: string[] = [];
          collectStringLeaves(config, values);
          return {
            success: false,
            message: maskSecrets({
              text: extractErrorMessage(error),
              values,
            }),
          };
        }
      },
    ),

    // ─── Connections ─────────────────────────────────────────────────────

    listConnections: os.listConnections.handler(async ({ input }) => {
      const { providerId } = input;

      const provider = providerRegistry.getProvider(providerId);
      if (!provider) {
        throw new ORPCError("NOT_FOUND", {
          message: `Provider not found: ${providerId}`,
        });
      }

      if (!provider.connectionSchema) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Provider ${providerId} does not support site-wide connections`,
        });
      }

      return connectionStore.listConnections(providerId);
    }),

    listConnectionSummaries: os.listConnectionSummaries.handler(
      async ({ input }) => {
        const { providerId } = input;
        const provider = providerRegistry.getProvider(providerId);
        // Unknown / non-connection providers simply have no summaries to list;
        // this endpoint is non-admin and discovery-oriented, so it returns an
        // empty list rather than throwing the way the admin listConnections does.
        if (!provider?.connectionSchema) return [];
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
        throw new ORPCError("NOT_FOUND", {
          message: `Connection not found: ${connectionId}`,
        });
      }

      return connection;
    }),

    createConnection: os.createConnection.handler(async ({ input }) => {
      const { providerId, name, config } = input;

      const provider = providerRegistry.getProvider(providerId);
      if (!provider) {
        throw new ORPCError("NOT_FOUND", {
          message: `Provider not found: ${providerId}`,
        });
      }

      if (!provider.connectionSchema) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Provider ${providerId} does not support site-wide connections`,
        });
      }

      const parseResult = provider.connectionSchema.safeValidate(config);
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
          throw new ORPCError("NOT_FOUND", {
            message: `Connection not found: ${connectionId}`,
          });
        }
        const provider = providerRegistry.getProvider(existing.providerId);
        if (provider?.connectionSchema) {
          const parseResult = provider.connectionSchema.safeValidate({
            ...existing.config,
            ...updates.config,
          });
          if (!parseResult.success) {
            throw new ORPCError("BAD_REQUEST", {
              message: `Invalid connection config: ${parseResult.error.message}`,
              data: buildConfigValidationErrorData(parseResult.error),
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
          createdAt: connection.createdAt,
          updatedAt: connection.updatedAt,
        };
      } catch (error) {
        if (error instanceof ConnectionNotFoundError) {
          throw new ORPCError("NOT_FOUND", { message: error.message });
        }
        throw error;
      }
    }),

    deleteConnection: os.deleteConnection.handler(async ({ input }) => {
      const { id: connectionId } = input;
      const deleted = await connectionStore.deleteConnection(connectionId);

      if (!deleted) {
        throw new ORPCError("NOT_FOUND", {
          message: `Connection not found: ${connectionId}`,
        });
      }

      return { success: true };
    }),

    testConnection: os.testConnection.handler(async ({ input }) => {
      const { id: connectionId } = input;

      const connection = await connectionStore.getConnectionWithCredentials(
        connectionId,
      );
      if (!connection) {
        return { success: false, message: "Connection not found" };
      }

      const provider = providerRegistry.getProvider(connection.providerId);
      if (!provider) {
        return { success: false, message: "Provider not found" };
      }

      if (!provider.testConnection) {
        return {
          success: true,
          message: "Provider does not support connection testing",
        };
      }

      try {
        const result = await provider.testConnection(connection.config);
        return result;
      } catch (error) {
        // The resolved connection config carries live credentials. A
        // provider error may echo a token (e.g. "401 with Bearer <token>").
        // There is no run-scoped secret registry on this path, so build a
        // per-call mask set from the resolved config's string leaves and
        // run the error through it before returning to the browser.
        const values: string[] = [];
        collectStringLeaves(connection.config, values);
        return {
          success: false,
          message: maskSecrets({
            text: extractErrorMessage(error),
            values,
          }),
        };
      }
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
      throw new ORPCError("NOT_FOUND", {
        message: `Provider not found: ${providerId}`,
      });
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
        `resolveOptions returned ${options.length} options for ${resolverName}`,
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

export type IntegrationRouter = ReturnType<typeof createIntegrationRouter>;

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
