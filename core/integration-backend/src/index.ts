import { legacyApi } from "./legacy-api";
import {
  runUpgradeStep,
  createBackendPlugin,
  coreServices,
  createExtensionPoint,
  createServiceRef,
  configRegistryValidatorExtensionPoint,
} from "@checkstack/backend-api";
import {
  integrationCapabilities,
  integrationAccess,
  pluginMetadata,
  integrationContract,
  integrationRoutes,
  integrationSettingsPage,
} from "@checkstack/integration-common";
import { countLabel, resolveRoute } from "@checkstack/common";
import { encryptCredentialBackups } from "./connection-credentials-migration";
import type { IntegrationProvider } from "./provider-types";
import { defineIntegrationProvider } from "./define-provider";

import * as schema from "./schema";
import { createIntegrationProviderRegistry } from "./provider-registry";
import {
  createConnectionStore,
  type ConnectionStore,
} from "./connection-store";
import { createIntegrationRouter } from "./router";
import { createIntegrationConfigValidator } from "./config-registry-validator";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import {
  secretReferenceExtensionPoint,
} from "@checkstack/secrets-backend-api";
import {
  createIntegrationSecretReferenceContributor,
} from "./secret-usage-contributor";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Service References
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Service reference for the connection store. Provider plugins inject
 * this to look up credentials when an automation action runs.
 */
export const connectionStoreRef = createServiceRef<ConnectionStore>(
  "integration.connectionStore",
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Extension Points
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Extension point for registering integration providers. After the
 * migration to the Automation Platform a provider is just the
 * connection metadata + dropdown resolvers + a test endpoint — the
 * per-event delivery work moved onto automation actions.
 */
export interface IntegrationProviderExtensionPoint {
  register<TConnection = undefined>(
    provider: IntegrationProvider<TConnection>,
  ): void;
}

/**
 * Register an integration provider: connection metadata, dropdown resolvers
 * and a connection test.
 */
export const integrationProviderExtensionPoint =
  createExtensionPoint<IntegrationProviderExtensionPoint>({ id: "integration.provider",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } }, description: "Register an integration provider: connection metadata, dropdown resolvers and a connection test.", since: "1.0.0" }
  );

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    const providerRegistry = createIntegrationProviderRegistry();

    env.registerCapabilities(Object.values(integrationCapabilities));

    env.registerExtensionPoint({
      ref: integrationProviderExtensionPoint,
      create: ({ plugin }) => ({
      // Erased at the registry boundary through the typed helper (no cast).
      register: (provider) => {
        providerRegistry.register(defineIntegrationProvider(provider), plugin);
      },
    }),
    });

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        advisoryLock: coreServices.advisoryLock,
        rpc: coreServices.rpc,
        config: coreServices.config,
        secrets: coreServices.secrets,
      },
      init: async ({
        logger,
        rpc,
        config,
        database,
        secrets,
      }) => {
        const { resolver: secretResolver, internal: internalSecrets } = secrets;
        logger.debug("🔌 Initializing Integration Backend...");

        const connectionStore = createConnectionStore({
          configService: config,
          providerRegistry,
          logger,
          // Unified credential resolution through the ONE secrets channel.
          credentials: { secretResolver, internalSecrets },
        });
        env.registerService({ ref: connectionStoreRef, impl: connectionStore });

        // The AI dry run checks connection configs against the provider schema.
        env.getExtensionPoint(configRegistryValidatorExtensionPoint).register(
          createIntegrationConfigValidator({
            providerRegistry,
            connectionProviderId: async (connectionId) => {
              const connection = await connectionStore.getConnection(connectionId);
              return connection?.providerId;
            },
          }),
        );

        // Report `${{ secrets.NAME }}` references to the secrets platform.
        env.getExtensionPoint(secretReferenceExtensionPoint).register(
          createIntegrationSecretReferenceContributor({
            listRawConnectionConfigs: () =>
              connectionStore.listRawConnectionConfigs(),
          }),
        );

        const router = createIntegrationRouter({
          db: database,
          providerRegistry,
          connectionStore,
          logger,
        });
        rpc.registerRouter({ router, contract: integrationContract, legacyApi });

        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [integrationSettingsPage] },
          commands: [
            {
              id: "connections",
              title: "Manage integration connections",
              subtitle: "Configure credentials for Jira, Teams, Webex, etc.",
              iconName: "Webhook",
              shortcuts: ["meta+shift+g", "ctrl+shift+g"],
              route: resolveRoute(integrationRoutes.routes.list),
              gate: { anyRule: [integrationAccess.manage] },
            },
          ],
        });

        logger.debug(
          `📡 Integration Backend init complete with ${countLabel({ count: providerRegistry.getProviders().length, singular: "provider" })}`,
        );

        // Handed to afterPluginsReady: all providers + their connectionSchemas
        // are registered only by then.
        return {
          runCredentialMigration: () => connectionStore.runCredentialMigration(),
        };
      },

      // Consolidate legacy inline connection credentials onto the secrets
      // platform once every provider (and its connectionSchema) is
      // registered. Idempotent + parity-verified + reversible (backup).
      afterPluginsReady: async ({
        logger,
        config,
        advisoryLock,
        initResult,
      }) => {
        await runUpgradeStep({
          name: "Encrypting the backups of connection credentials",
          logger,
          run: () =>
            encryptCredentialBackups({
              configService: config,
              advisoryLock,
              logger,
            }),
        });
        await runUpgradeStep({
          name: "Moving connection credentials into the secret store",
          logger,
          run: () => initResult.runCredentialMigration(),
        });
      },
    });
  },
});

// ─── Re-exports ─────────────────────────────────────────────────────────


export type {
  TestConnectionResult,
  ProviderDocumentation,
  ConnectionOption,
  GetConnectionOptionsParams,
  ErasedGetConnectionOptionsParams,
  IntegrationProvider,
  ErasedIntegrationProvider,
  RegisteredIntegrationProvider,
  TypedProviderConnection,
} from "./provider-types";

export {
  defineIntegrationProvider,
  parseConnectionConfig,
  ConnectionConfigInvalidError,
} from "./define-provider";

export type { ConnectionStore } from "./connection-store";
