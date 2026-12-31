import {
  runUpgradeStep, coreServices, createBackendPlugin } from "@checkstack/backend-api";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import { secretReferenceExtensionPoint } from "@checkstack/secrets-backend-api";
import {
  storageAdapterExtensionPoint,
  storageServiceRef,
  type StorageService,
} from "@checkstack/storage-backend-api";
import {
  pluginMetadata,
  storageAccess,
  storageCapabilities,
  storageContract,
  storageRoutes,
  storageSettingsPage,
} from "@checkstack/storage-common";
import {
  createAdapterConfigStore,
  type AdapterConfigStore,
} from "./adapter-config";
import { createAdapterRegistry } from "./adapter-registry";
import { createStorageSecretReferenceContributor } from "./adapter-secrets";
import { createConnectionPool } from "./connection-pool";
import { createGcStateStore, runGc } from "./gc";
import { gcJob, MovePayloadSchema, moveWorker, resumeMovesJob } from "./jobs";
import { resumeStaleMoves, runMove, type MoveDeps } from "./move";
import { createMoveStore } from "./move-store";
import { createNamespaceRegistry } from "./namespace-registry";
import { createObjectIndex } from "./object-index";
import { createStorageRouter } from "./router";
import * as schema from "./schema";
import {
  bindStorageService,
  createAdapterConnector,
  createStorageService,
  type StorageCore,
} from "./storage-service";
import {
  adaptersToVerify,
  createPodReportStore,
  newPodId,
  reportVisibility,
  VISIBILITY_INTERVAL_MS,
} from "./visibility";

const notReady = () => new Error("storage: the service is not initialized yet");

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(storageCapabilities));

    // Adapters and namespaces are code, not state: the same on every pod, so a
    // pod-local registry is correct (nothing queryable lives in them). The pool
    // holds this pod's live connections; an uninstalled adapter plugin's is
    // closed and dropped with its registry entry.
    const pool = createConnectionPool({
      onCloseError: ({ adapterId, error }) =>
        console.warn(
          `[storage] Closing the "${adapterId}" connection failed: ${extractErrorMessage(error)}`,
        ),
    });
    const adapters = createAdapterRegistry({
      onRemoved: ({ adapterId }) => void pool.release({ adapterId }),
    });
    const namespaces = createNamespaceRegistry();
    env.registerExtensionPoint({
      ref: storageAdapterExtensionPoint,
      create: ({ plugin }) => ({
        register: (adapter) => adapters.register({ adapter, owner: plugin }),
      }),
    });

    // The service needs the database, which only exists in init(). Register a
    // factory now (the register phase) that gives EACH consuming plugin its own
    // bound service, delegating to the shared core once init has built it. The
    // binding is what makes a namespace its registrant's: `registerNamespace`
    // works at any time and records the calling plugin as the owner.
    let service: StorageCore | undefined;
    const real = (): StorageCore => {
      if (!service) throw notReady();
      return service;
    };
    const delegating: StorageCore = {
      getNamespaceState: (args) => real().getNamespaceState(args),
      put: (args) => real().put(args),
      get: (args) => real().get(args),
      getBytes: (args) => real().getBytes(args),
      head: (args) => real().head(args),
      has: (args) => real().has(args),
      delete: (args) => real().delete(args),
      deleteUnused: (args) => real().deleteUnused(args),
      list: (args) => real().list(args),
    };
    env.registerServiceFactory({
      ref: storageServiceRef,
      factory: ({ consumer }): StorageService =>
        bindStorageService({
          core: delegating,
          namespaces,
          owner: { pluginId: consumer.pluginId },
        }),
    });

    // Set in init(); the one-time rename of settings that still name an adapter
    // by its bare id runs in afterPluginsReady, once every adapter has registered.
    let configStore: AdapterConfigStore | undefined;

    const podId = newPodId();
    let stopVisibility: (() => void) | undefined;
    let leaveVisibility: (() => Promise<void>) | undefined;
    env.registerShutdownHook({
      name: "storage-remove-pod-report",
      timeoutMs: 3000,
      run: async () => {
        stopVisibility?.();
        await leaveVisibility?.();
        await pool.closeAll();
      },
    });

    env.registerInit({
      schema,
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        config: coreServices.config,
        advisoryLock: coreServices.advisoryLock,
        secrets: coreServices.secrets,
      },
      init: async ({
        database,
        rpc,
        logger,
        config,
        advisoryLock,
        secrets,
      }) => {
        logger.debug("Initializing Storage Backend...");
        const configs = createAdapterConfigStore({
          config,
          registry: adapters,
        });
        configStore = configs;
        const index = createObjectIndex({ db: database });
        const moves = createMoveStore({ db: database });
        const gcState = createGcStateStore({ db: database });
        const reports = createPodReportStore({ db: database });
        const connect = createAdapterConnector({
          registry: adapters,
          configs,
          secrets: secrets.resolver,
          pool,
        });

        service = createStorageService({
          namespaces,
          configs,
          index,
          connect,
          warn: (message) => logger.warn(`[storage] ${message}`),
        });

        const worker = env.registerWorker({
          ...moveWorker,
          payload: MovePayloadSchema,
          handler: async ({ data: { sizeClass } }) => {
            await runMove({ deps: moveDeps, sizeClass });
          },
        });
        const moveDeps: MoveDeps = {
          namespaces,
          configs,
          index,
          moves,
          connect,
          enqueue: async ({ sizeClass, nonce }) => {
            await worker.enqueue({
              data: { sizeClass, nonce },
              jobId: `${sizeClass}-${nonce}`,
            });
          },
          logger: {
            debug: (message) => logger.debug(`[storage] ${message}`),
            warn: (message) => logger.warn(`[storage] ${message}`),
            error: (message) => logger.error(`[storage] ${message}`),
          },
        };
        const gcDeps = {
          namespaces,
          index,
          storage: service,
          state: gcState,
          advisoryLock,
          logger: moveDeps.logger,
        };

        env.registerJob({
          ...gcJob,
          run: async () => {
            await runGc({ deps: gcDeps });
          },
        });
        env.registerJob({
          ...resumeMovesJob,
          run: async () => {
            const resumed = await resumeStaleMoves({ deps: moveDeps });
            if (resumed > 0)
              logger.warn(`[storage] Resumed ${resumed} interrupted move(s).`);
          },
        });

        rpc.registerRouter({
          router: createStorageRouter({
            registry: adapters,
            configs,
            secrets: secrets.resolver,
            namespaces,
            index,
            moves,
            gcState,
            reports,
            podId,
            moveDeps,
            gcDeps,
          }),
          contract: storageContract,
        });

        env
          .getExtensionPoint(secretReferenceExtensionPoint)
          .register(
            createStorageSecretReferenceContributor({
              registry: adapters,
              configs,
            }),
          );

        // Every pod reports what it can see in a shared folder, so the page can
        // say whether ALL instances reach the same files.
        const round = async () => {
          try {
            await reportVisibility({
              podId,
              registry: adapters,
              configs,
              connect,
              reports,
            });
            await reports.prune({ olderThanMs: 10 * 60 * 1000 });
          } catch (error) {
            logger.debug(
              `[storage] Pod visibility report failed: ${extractErrorMessage(error)}`,
            );
          }
        };
        void round();
        const timer = setInterval(() => void round(), VISIBILITY_INTERVAL_MS);
        stopVisibility = () => clearInterval(timer);
        leaveVisibility = async () => {
          await reports.remove({ podId });
          // Take this pod's marker out of every shared folder it wrote to, so
          // the others stop counting it right away.
          const verify = await adaptersToVerify({
            registry: adapters,
            configs,
          });
          for (const adapterId of verify.keys()) {
            const connected = await connect({ adapterId }).catch(() => {});
            await connected?.backend.markers?.remove({ podId }).catch(() => {});
          }
        };

        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [storageSettingsPage] },
          commands: [
            {
              id: "settings",
              label: "Storage",
              subtitle:
                "Where features keep their files: S3, a local folder or PostgreSQL",
              icon: "HardDrive",
              route: resolveRoute(storageRoutes.routes.home),
              gate: { anyRule: [storageAccess.manage] },
            },
          ],
        });

        logger.debug("✅ Storage Backend initialized.");
      },

      afterPluginsReady: async ({ logger, advisoryLock }) => {
        // Settings saved before adapter ids were qualified name an adapter by its
        // bare id; rename them now that every adapter plugin has registered. The
        // SQL migration covers this plugin's own tables, but a plugin migration
        // cannot reach the platform config table these rows live in.
        await runUpgradeStep({
          name: "Renaming storage adapters in saved settings",
          logger,
          run: async () => {
            const migrated = await configStore?.migrateLegacyIds();
          if (
            migrated &&
            (migrated.renamedSettings.length > 0 ||
              migrated.rewrittenSelections.length > 0)
          ) {
            logger.info(
              `[storage] Qualified adapter ids in saved settings: ${migrated.renamedSettings.length} settings row(s), ${migrated.rewrittenSelections.length} class selection(s).`,
            );
          }
          },
        });
        await runUpgradeStep({
          name: "Encrypting the stored storage adapter settings",
          logger,
          run: async () => configStore?.heal({ advisoryLock, logger }),
        });
      },
    });
  },
});

export { createHeadlessStorageService } from "./headless";
export * as storageSchema from "./schema";
