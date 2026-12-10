import {
  createBackendPlugin,
  createExtensionPoint,
  coreServices,
} from "@checkstack/backend-api";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  pluginMetadata,
  gitopsCapabilities,
  gitopsAccess,
  gitopsRoutes,
  gitopsContract,
  gitopsSettingsPage,
  gitopsKindRegistrySection,
} from "@checkstack/gitops-common";
import { resolveRoute, flattenAccessRules } from "@checkstack/common";
import type { PluginMetadata } from "@checkstack/common";
import { registerSearchProvider } from "@checkstack/command-backend";
import type {
  EntityKindDefinition,
  EntityKindExtensionDefinition,
  EntityKindRegistry,
} from "@checkstack/gitops-common";
import { createEntityKindRegistry } from "./kind-registry";
import { createGitOpsRouter } from "./router";
import { createSchemasHandler } from "./schemas-handler";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { buildGitopsGuidance } from "./ai/guidance";
import { setupSyncWorker } from "./sync/sync-worker";
import { bindSyncEventListener } from "./sync/provenance-events";
import { gitopsHooks } from "./hooks";
import {
  secretResolverRef,
  secretReferenceExtensionPoint,
  secretsChangedHook,
} from "@checkstack/secrets-backend";
import { createGitOpsSecretReferenceContributor } from "./secret-usage-contributor";
import { invalidateProvenanceForSecret } from "./secret-invalidation";
import * as schema from "./schema";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { gitopsTourContribution } from "@checkstack/gitops-common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Extension Points
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Extension point for the Entity Kind Registry.
 * Plugins use this during their `register()` phase to register entity kinds
 * and spec extensions for the GitOps system.
 *
 * @example
 * ```typescript
 * import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
 *
 * // In your plugin's register() function:
 * const registry = env.getExtensionPoint(entityKindExtensionPoint);
 * registry.registerKind({
 *   apiVersion: "checkstack.io/v1alpha1",
 *   kind: "System",
 *   specSchema: z.object({ description: z.string().optional() }),
 *   reconcile: async ({ entity }) => { ... },
 * });
 * ```
 */
export const entityKindExtensionPoint =
  createExtensionPoint<EntityKindRegistry>("gitops.entity-kind-registry");

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Welcome-tour chapters (shown in the UI and listed by the assistant).
    env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(gitopsTourContribution);
    // Create the kind registry
    const kindRegistry = createEntityKindRegistry();

    // How to write GitOps files well (discover -> read -> draft -> validate).
    const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
    for (const section of buildGitopsGuidance()) {
      aiGuidance.contribute(section, pluginMetadata);
    }

    // Register access rules
    env.registerAccessRules(flattenAccessRules(gitopsAccess));
    env.registerCapabilities(Object.values(gitopsCapabilities));

    // Register the Entity Kind Extension Point
    // Other plugins call this to register their entity kinds and extensions
    env.registerExtensionPoint(entityKindExtensionPoint, {
      registerKind<TSpec>(
        definition: EntityKindDefinition<TSpec>,
        pluginMetadata?: PluginMetadata,
      ) {
        kindRegistry.registerKind(definition, pluginMetadata);
      },
      registerKindExtension<TExtensionSpec>(
        definition: EntityKindExtensionDefinition<TExtensionSpec>,
        pluginMetadata?: PluginMetadata,
      ) {
        kindRegistry.registerKindExtension(definition, pluginMetadata);
      },
      registerSpecSchemaDocumentation(params) {
        kindRegistry.registerSpecSchemaDocumentation(params);
      },
      registerSpecSchemaDocumentationProvider(provider) {
        kindRegistry.registerSpecSchemaDocumentationProvider(provider);
      },
    });

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        queueManager: coreServices.queueManager,
        secretResolver: secretResolverRef,
      },
      init: async ({
        logger,
        database,
        rpc,
        queueManager,
        secretResolver,
      }) => {
        logger.debug("🔄 Initializing GitOps Backend...");

        const db = database as SafeDatabase<typeof schema>;

        // Report repository-managed entities that reference secrets to the
        // Secrets platform's "Used by" view (secrets.getSecretUsage).
        env
          .getExtensionPoint(secretReferenceExtensionPoint)
          .contribute(
            createGitOpsSecretReferenceContributor({ getDb: () => db }),
            pluginMetadata,
          );

        const router = createGitOpsRouter({
          database: db,
          queueManager,
          kindRegistry,
          secretResolver,
        });
        rpc.registerRouter(router, gitopsContract);
        // JSON Schemas of the kinds at a stable URL, for editor validation
        // (`/api/gitops/v1/schemas/<Kind>.json`). A plain HTTP route: never versioned.
        rpc.registerHttpHandler(
          createSchemasHandler({ kindRegistry }),
          "/v1/schemas",
        );

        // Register the "GitOps" and "Kind Registry" navigation commands in the
        // command palette so both sidebar destinations are reachable from Cmd+K.
        registerSearchProvider({
          pluginMetadata,
          settings: {
            pages: [gitopsSettingsPage],
            sections: [gitopsKindRegistrySection],
          },
          commands: [
            {
              id: "home",
              title: "GitOps",
              subtitle: "Manage Git providers and sync status",
              iconName: "GitBranch",
              route: resolveRoute(gitopsRoutes.routes.home),
              requiredAccessRules: [gitopsAccess.provider.read],
            },
            {
              id: "kinds",
              title: "Kind registry",
              subtitle: "Browse entity kind definitions and schemas",
              iconName: "Blocks",
              route: resolveRoute(gitopsRoutes.routes.kinds),
              requiredAccessRules: [gitopsAccess.kinds.read],
            },
          ],
        });

        logger.debug("✅ GitOps Backend initialized.");
      },
      afterPluginsReady: async ({
        logger,
        database,
        queueManager,
        secretResolver,
        emitHook,
        onHook,
      }) => {
        // A rotated or deleted secret changes what entities referencing it
        // resolve to: clear their content hash so the next sync re-reconciles.
        onHook(
          secretsChangedHook,
          async ({ name }) => {
            await invalidateProvenanceForSecret({
              db: database as SafeDatabase<typeof schema>,
              secretName: name,
            });
          },
          { mode: "work-queue", workerGroup: "gitops-secret-resync" },
        );

        // Tell subscribers (the system hub) when a sync-history event lands.
        bindSyncEventListener((event) => {
          void emitHook(gitopsHooks.syncEventRecorded, event).catch((error) => {
            logger.warn(`gitops sync event hook failed: ${String(error)}`);
          });
        });
        const registeredKinds = kindRegistry.getKinds();
        logger.debug(
          `🔄 GitOps: ${registeredKinds.length} entity kinds registered: ${registeredKinds.map((k) => k.kind).join(", ")}`,
        );

        const db = database as SafeDatabase<typeof schema>;

        // Resolve ${{ secrets.NAME }} via the central Secrets platform
        // (secretResolverRef) instead of reading the gitops secrets table
        // directly. The Secrets platform owns the table now.
        const secretStore = {
          resolve: (name: string): Promise<string> =>
            secretResolver.resolveSecret({ name }),
        };

        // Bootstrap sync worker
        await setupSyncWorker({
          db,
          logger,
          queueManager,
          kindRegistry,
          secretStore,
        });
      },
    });
  },
});

export { gitopsHooks } from "./hooks";
export {
  validateKindDocs,
  type KindDocsProblem,
} from "./manifest/validate-kind-docs";
export {
  createEntityKindRegistry,
  type InternalEntityKindRegistry,
} from "./kind-registry";

// Re-export types for consumer plugins
export type {
  EntityKindDefinition,
  EntityKindExtensionDefinition,
  EntityKindRegistry,
  ReconcileContext,
} from "@checkstack/gitops-common";
