import { legacyApi } from "./legacy-api";
import { notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import { runUpgradeStep, configRegistryValidatorExtensionPoint, createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import { encryptClearProviderConfigs } from "./clear-secret-backfill";
import { createGitopsNotificationAccessResolver } from "./notification-access";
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
import { resolveRoute, resolveText } from "@checkstack/common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import {
  entityKindExtensionPoint,
  gitopsHooks,
  gitopsProviderTypeExtensionPoint,
  type EntityKindDefinition,
  type EntityKindExtensionDefinition,
} from "@checkstack/gitops-backend-api";
import { createEntityKindRegistry } from "./kind-registry";
import { createGitOpsRouter } from "./router";
import {
  createProviderConfigValidator,
  createProviderTypeRegistry,
} from "./provider-types";
import { createGitOpsLockService } from "./lock-service";
import { createSchemasHandler } from "./schemas-handler";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { buildGitopsGuidance } from "./ai/guidance";
import { createSyncWorker, scheduleExistingProviders } from "./sync/sync-worker";
import { createSyncLocks } from "./sync/sync-locks";
import { bindSyncEventListener } from "./sync/provenance-events";
import {
  secretReferenceExtensionPoint,
} from "@checkstack/secrets-backend-api";
import { secretsChangedHook } from "@checkstack/secrets-common";
import {
  createGitOpsSecretReferenceContributor,
} from "./secret-usage-contributor";
import { invalidateProvenanceForSecret } from "./secret-invalidation";
import * as schema from "./schema";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { gitopsTourContribution } from "@checkstack/gitops-common";
import {
  gitopsProviderTarget,
  gitopsSyncFailingProblem,
  gitopsSyncHealthAlertType,
} from "@checkstack/gitops-common";
import { deferProblemKind, problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import {
  alertTypeToRecord,
  NotificationApi,
  targetToRegistration,
} from "@checkstack/notification-common";
import { eq } from "drizzle-orm";
import type { InferClient } from "@checkstack/common";
import { buildGitopsSyncProblemDispatch, createGitopsSyncProblemReporter } from "./problems";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Create the kind registry
    const kindRegistry = createEntityKindRegistry();
    const providerTypes = createProviderTypeRegistry();
    env.registerExtensionPoint({
      ref: gitopsProviderTypeExtensionPoint,
      create: ({ plugin }) => ({
      register(type) {
        providerTypes.register({ type, owner: plugin });
      },
    }),
    });
    // Register access rules
    env.registerCapabilities(Object.values(gitopsCapabilities));

    // Register the Entity Kind Extension Point
    // Other plugins call this to register their entity kinds and extensions
    env.registerExtensionPoint({
      ref: entityKindExtensionPoint,
      create: ({ plugin }) => ({
      register<TSpec>(definition: EntityKindDefinition<TSpec>) {
        kindRegistry.register(definition, plugin);
      },
      registerKindExtension<TExtensionSpec>(
        definition: EntityKindExtensionDefinition<TExtensionSpec>,
      ) {
        kindRegistry.registerKindExtension(definition, plugin);
      },
      registerSpecSchemaDocumentation(params) {
        kindRegistry.registerSpecSchemaDocumentation(params, plugin);
      },
      registerSpecSchemaDocumentationProvider(provider) {
        kindRegistry.registerSpecSchemaDocumentationProvider(provider, plugin);
      },
    }),
    });

    // ─── Problems: "GitOps sync failing" ───────────────────────────────────
    // Every sync run reports its outcome; the problems platform owns the
    // lifecycle and calls `notify` from its outbox (provider readers hear
    // about it without a follow). gitops cannot import notification-backend
    // (it depends on gitops), so the follow target and alert type are
    // registered over RPC.
    let problemNotifications: InferClient<typeof NotificationApi> | undefined;
    const syncProblems = deferProblemKind({ kind: gitopsSyncFailingProblem,
        notify: async (context) => {
          if (!problemNotifications) {
            throw new Error("Notification client not ready yet; the outbox retries");
          }
          await problemNotifications.notifyFollowers(
            buildGitopsSyncProblemDispatch({ context }),
          );
        },
      });

    env.registerInit({
      schema,
      clients: { notification: NotificationApi, auth: AuthApi },
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        queueManager: coreServices.queueManager,
        secrets: coreServices.secrets,
        advisoryLock: coreServices.advisoryLock,
        auth: coreServices.auth,
      },
      init: async ({
        clients: { auth: authClient },
        auth,
        logger,
        database,
        rpc,
        queueManager,
        secrets,
      }) => {
        // Problem kinds are contributed from init (register() only declares).
        syncProblems.registerOn({ extensionPoint: env.getExtensionPoint(problemKindExtensionPoint), logger });
        // Providers carry no per-object grants: a person hears about one with
        // the provider read rule, a team channel while a current manager of
        // the team holds it.
        env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(
          createGitopsNotificationAccessResolver({ authClient }),
        );
        const { resolver: secretResolver } = secrets;
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(gitopsTourContribution);

        // How to write GitOps files well (discover -> read -> draft -> validate).
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildGitopsGuidance()) {
          aiGuidance.register(section);
        }

        logger.debug("🔄 Initializing GitOps Backend...");

        // A kind deletion releases the deleted object's team grants (the
        // declared `deletes` of its API delete procedure), like the API does.
        kindRegistry.bindGrantReleaser(auth);

        const db = database as SafeDatabase<typeof schema>;

        // The lock every `meta.gitops` procedure is checked against.
        env.registerService({
          ref: coreServices.gitopsLock,
          impl: createGitOpsLockService({ getDb: () => db }),
        }
        );

        // Report repository-managed entities that reference secrets to the
        // Secrets platform's "Used by" view (secrets.getSecretUsage).
        env
          .getExtensionPoint(secretReferenceExtensionPoint)
          .register(
            createGitOpsSecretReferenceContributor({ getDb: () => db }),
          );

        // The AI dry run of createProvider / updateProvider validates the
        // config against the provider type's own form.
        env.getExtensionPoint(configRegistryValidatorExtensionPoint).register(
          createProviderConfigValidator({
            registry: providerTypes,
            providerTypeOf: async (providerId) => {
              const [row] = await db
                .select({ type: schema.providers.type })
                .from(schema.providers)
                .where(eq(schema.providers.id, providerId))
                .limit(1);
              return row?.type;
            },
          }),
        );

        const router = createGitOpsRouter({
          database: db,
          queueManager,
          kindRegistry,
          providerTypes,
          secretResolver,
          logger,
          onProviderDeleted: async ({ providerId }) => {
            await syncProblems.deleteForSubject({ providerId });
          },
        });
        rpc.registerRouter({ router, contract: gitopsContract, legacyApi });
        // JSON Schemas of the kinds at a stable URL, for editor validation
        // (`/api/gitops/v1/schemas/<Kind>.json`). A plain HTTP route: never versioned.
        rpc.registerHttpHandler({ handler: createSchemasHandler({ kindRegistry }), path: "/v1/schemas" }
        );

        // Register the "GitOps" and "Kind Registry" navigation commands in the
        // command palette so both sidebar destinations are reachable from Cmd+K.
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: {
            pages: [gitopsSettingsPage],
            sections: [gitopsKindRegistrySection],
          },
          commands: [
            {
              id: "home",
              label: "GitOps",
              subtitle: "Manage Git providers and sync status",
              icon: "GitBranch",
              route: resolveRoute(gitopsRoutes.routes.home),
              gate: { anyRule: [gitopsAccess.provider.read] },
            },
            {
              id: "kinds",
              label: "GitOps file reference",
              subtitle: "How to write files for GitOps, with examples",
              icon: "Blocks",
              route: resolveRoute(gitopsRoutes.routes.kinds),
              gate: { anyRule: [gitopsAccess.kinds.read] },
            },
          ],
        });

        logger.debug("✅ GitOps Backend initialized.");
      },
      afterPluginsReady: async ({
        clients: { notification },
        logger,
        database,
        queueManager,
        secrets,
        emitHook,
        onHook,
        advisoryLock,
      }) => {
        const { resolver: secretResolver } = secrets;
        for (const taken of kindRegistry.displacedRegistrations()) {
          logger.warn(
            `GitOps kind extension "${taken.name}" of third-party plugin '${taken.pluginId}' was removed: first-party plugin '${taken.displacedBy}' claimed the name.`,
          );
        }
        // A rotated or deleted secret changes what entities referencing it
        // resolve to: clear their content hash so the next sync re-reconciles.
        onHook({
          hook: secretsChangedHook,
          listener: async ({ name }) => {
            await invalidateProvenanceForSecret({
              db: database as SafeDatabase<typeof schema>,
              secretName: name,
            });
          },
          options: { mode: "work-queue", workerGroup: "gitops-secret-resync", staleAfterSeconds: "never" },
        });

        // Tell subscribers (the system hub) when a sync-history event lands.
        bindSyncEventListener((event) => {
          // `syncEventRecorded` is `bestEffort`: the bus logs a failed delivery.
          void emitHook({
            hook: gitopsHooks.syncEventRecorded,
            payload: event,
          });
        });
        const registeredKinds = kindRegistry.getKinds();
        logger.debug(
          `🔄 GitOps: ${registeredKinds.length} entity kinds registered: ${registeredKinds.map((k) => k.kind).join(", ")}`,
        );

        const db = database as SafeDatabase<typeof schema>;

        await runUpgradeStep({
          name: "Encrypting the secrets of GitOps providers",
          logger,
          run: () => encryptClearProviderConfigs({ db, providerTypes, advisoryLock, logger }),
        });

        // Resolve ${{ secrets.NAME }} via the central Secrets platform
        // (secretResolverRef) instead of reading the gitops secrets table
        // directly. The Secrets platform owns the table now.
        const secretStore = {
          resolve: (name: string): Promise<string> =>
            secretResolver.resolveSecret({ name }),
        };

        problemNotifications = notification;
        try {
          await notification.registerNotificationTarget(
            targetToRegistration(gitopsProviderTarget),
          );
          await notification.registerAlertType(alertTypeToRecord(gitopsSyncHealthAlertType));
        } catch (error) {
          logger.warn(`GitOps: registering the sync-health alert type failed: ${String(error)}`);
        }

        // Bootstrap sync worker
        env.registerWorker(
          createSyncWorker({
            db,
            logger,
            kindRegistry,
            providerTypes,
            secretStore,
            locks: createSyncLocks({ advisoryLock }),
            onProviderSynced: async (providerId) => {
              // Best-effort: a provider's own post-sync work (the Backstage team
              // sync) subscribes in work-queue mode.
              void emitHook({
                hook: gitopsHooks.providerSyncCompleted,
                payload: { providerId },
              });
            },
            onSyncOutcome: createGitopsSyncProblemReporter({
              handle: syncProblems,
              loadProvider: async (providerId) => {
                const [row] = await db
                  .select({
                    id: schema.providers.id,
                    type: schema.providers.type,
                    target: schema.providers.target,
                    syncInterval: schema.providers.syncInterval,
                  })
                  .from(schema.providers)
                  .where(eq(schema.providers.id, providerId))
                  .limit(1);
                if (!row) return null;
                const typeLabel = providerTypes.get(row.type)?.label;
                return { ...row, typeLabel: typeLabel ? resolveText(typeLabel) : "a Git host" };
              },
            }),
          }),
        );
        await scheduleExistingProviders({ db, logger, queueManager });
      },
    });
  },
});

export {
  validateKindDocs,
  type KindDocsProblem,
} from "./manifest/validate-kind-docs";
// Test support: contributors' tests build a registry to exercise their kinds.
export {
  createEntityKindRegistry,
  type InternalEntityKindRegistry,
} from "./kind-registry";
