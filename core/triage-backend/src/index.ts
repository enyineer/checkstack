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
  wallLinksSettingsPage,
} from "@checkstack/triage-common";
import { registerSearchProvider } from "@checkstack/command-backend";
import * as schema from "./schema";
import {
  triageIssuesExtensionPoint,
  triageScopeExtensionPoint,
  triageTasksExtensionPoint,
  triageTimelineExtensionPoint,
} from "./extension-points";
import { createWallLinkStore } from "./wall-links";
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
// - Wall links: Postgres (`triage_wall_links`). The per-link read rate limit
//   and `lastUsedAt` are one atomic UPDATE on that row, so the limit holds
//   across every pod.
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
    env.registerExtensionPoint(triageTimelineExtensionPoint, {
      contribute: (provider, meta) => registry.addTimeline(provider, meta),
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

        rpc.registerRouter(
          createTriageRouter({
            service,
            wallLinks: createWallLinkStore({ db }),
          }),
          triageContract,
        );

        const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildTriageGuidance()) {
          guidance.contribute(section, pluginMetadata);
        }

        // Settings > Organization > Wall links (palette, findSettings).
        registerSearchProvider({
          pluginMetadata,
          settings: { pages: [wallLinksSettingsPage] },
        });

        logger.debug("✅ Triage backend initialized");
      },
      afterPluginsReady: async ({ database, logger, onHook }) => {
        const typedDb = database as SafeDatabase<typeof schema>;
        const store = createTriageAckStore({ db: typedDb });
        const wallLinks = createWallLinkStore({ db: typedDb });
        // A deleted user's personal snoozes go with them, and the wall links
        // they issued stop working (their scope was bounded by that user's view).
        onHook(
          authHooks.userDeleted,
          async ({ userId }) => {
            await store.deleteForUser({ userId });
            await wallLinks.revokeForUser({ userId });
            logger.debug(
              `[triage] removed snoozes and revoked wall links of deleted user ${userId}`,
            );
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
  triageTimelineExtensionPoint,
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
  TriageTimeline,
  TriageTimelineExtensionPoint,
  TriageTimelineProvider,
  TriageTimelineWindow,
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
