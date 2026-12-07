import {
  createBackendPlugin,
  coreServices,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import { createCachedScope } from "@checkstack/cache-utils";
import {
  aiGuidanceExtensionPoint,
  systemSignalsExtensionPoint,
} from "@checkstack/ai-backend";
import { authHooks } from "@checkstack/auth-backend";
import {
  pluginMetadata,
  TRIAGE_ISSUES_CHANGED,
  triageAccessRules,
  triageContract,
} from "@checkstack/triage-common";
import * as schema from "./schema";
import {
  triageIssuesExtensionPoint,
  triageScopeExtensionPoint,
  triageTasksExtensionPoint,
} from "./extension-points";
import { createTriageRegistry } from "./registry";
import {
  createDebouncedEmitter,
  createTriageService,
  type TriageSourceCache,
} from "./service";
import { createTriageAckStore } from "./ack-store";
import { createSystemAccessResolver } from "./gate";
import { createTriageRouter } from "./router";
import { buildTriageGuidance } from "./guidance";

/** One `TRIAGE_ISSUES_CHANGED` per second at most, per pod. */
const SIGNAL_DEBOUNCE_MS = 1000;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Triage platform plugin
//
// Owns the cross-system issues contract (D10): domain plugins contribute issue
// sources, scope providers and task sources through the extension points
// below; triage imports no domain package.
//
// State & scale:
// - Issues: derived on read from each owning plugin's durable tables; the
//   per-source global result is cached on the SHARED platform cache (Redis in a
//   multi-pod deployment) for 15 s and evicted when a source reports a change.
// - Acknowledgements and snoozes: Postgres (`triage_acknowledgements`,
//   `triage_snoozes`), so every pod returns the same answer.
// - The source registry and the 1 s signal debounce are pod-local but derived
//   (rebuilt identically at boot) or pure timing, never a source of truth.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerAccessRules(triageAccessRules);

    const registry = createTriageRegistry();
    // Set in init; a change reported before init only misses a cache that
    // cannot hold anything yet.
    let onSourceChanged:
      | ((args: { sourceId: string; systemIds?: string[] }) => void)
      | undefined;

    env.registerExtensionPoint(triageIssuesExtensionPoint, {
      contribute: (source, meta) => {
        registry.addSource(source, meta);
        source.subscribe?.(({ systemIds }) =>
          onSourceChanged?.({ sourceId: source.sourceId, systemIds }),
        );
      },
    });
    env.registerExtensionPoint(triageScopeExtensionPoint, {
      registerScope: (provider, meta) => registry.addScope(provider, meta),
      provideDirectory: (directory, meta) =>
        registry.setDirectory(directory, meta),
    });
    env.registerExtensionPoint(triageTasksExtensionPoint, {
      contribute: (source, meta) => registry.addTaskSource(source, meta),
    });
    // Deprecated (one release): third-party contributors of ai-backend's old
    // `systemSignalsExtensionPoint` keep working, read per principal (no cache).
    env.registerExtensionPoint(systemSignalsExtensionPoint, {
      contribute: (contributor) => registry.addLegacy(contributor),
    });

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        cacheManager: coreServices.cacheManager,
        signalService: coreServices.signalService,
      },
      init: async ({
        logger,
        database,
        rpc,
        rpcClient,
        cacheManager,
        signalService,
      }) => {
        const db = database as SafeDatabase<typeof schema>;

        const scope = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
          onError: (op, error) =>
            logger.warn(`[triage] cache ${op} failed: ${String(error)}`),
        });
        const cache: TriageSourceCache = {
          read: ({ sourceId, ttlMs, load }) =>
            scope.wrap(`source:${sourceId}`, load, { ttlMs }),
          evict: ({ sourceId }) => scope.invalidate(`source:${sourceId}`),
        };

        const emitter = createDebouncedEmitter({
          delayMs: SIGNAL_DEBOUNCE_MS,
          emit: (payload) => {
            void signalService
              .broadcast(TRIAGE_ISSUES_CHANGED, payload)
              .catch((error: unknown) =>
                logger.warn(
                  `[triage] signal broadcast failed: ${extractErrorMessage(error)}`,
                ),
              );
          },
        });

        const service = createTriageService({
          registry,
          cache,
          store: createTriageAckStore({ db }),
          resolver: createSystemAccessResolver(rpcClient),
          emitChanged: emitter.schedule,
          logger,
        });
        onSourceChanged = (args) => {
          void service.notifyChanged(args);
        };

        rpc.registerRouter(createTriageRouter({ service }), triageContract);

        const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildTriageGuidance()) {
          guidance.contribute(section, pluginMetadata);
        }

        logger.debug("✅ Triage backend initialized");
      },
      afterPluginsReady: async ({ database, logger, onHook }) => {
        const store = createTriageAckStore({
          db: database as SafeDatabase<typeof schema>,
        });
        // A deleted user's personal snoozes go with them.
        onHook(
          authHooks.userDeleted,
          async ({ userId }) => {
            await store.deleteForUser({ userId });
            logger.debug(`[triage] removed snoozes of deleted user ${userId}`);
          },
          { mode: "work-queue", workerGroup: "triage-user-cleanup" },
        );
      },
    });
  },
});

export {
  triageIssuesExtensionPoint,
  triageScopeExtensionPoint,
  triageTasksExtensionPoint,
  createTriageChangeNotifier,
} from "./extension-points";
export type {
  TriageChangeListener,
  TriageChangeNotifier,
  TriageIssueSource,
  TriageIssuesExtensionPoint,
  TriageScopeExtensionPoint,
  TriageScopeProvider,
  TriageSystemDescription,
  TriageSystemDirectory,
  TriageTaskDraft,
  TriageTaskSource,
  TriageTasksExtensionPoint,
} from "./extension-points";
export { withTriageNotify } from "./notify";
export {
  createSystemAccessResolver,
  filterAccessibleIds,
  gateSources,
  principalGrantedRuleIds,
  type SystemAccessResolver,
} from "./gate";
export {
  draftsFromLegacyMap,
  signalToDraft,
  type LegacySystemSignal,
  type LegacySystemSignalsContributor,
  type LegacySystemSignalsMap,
} from "./legacy";
export {
  createLinkedStreamTriageSource,
  deriveLinkedStreamDrafts,
  type LinkedStreamEventMapping,
  type LinkedStreamStatusLike,
} from "./linked-streams";
