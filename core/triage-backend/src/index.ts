import {
  createBackendPlugin,
  coreServices,
  notificationAcknowledgeActionExtensionPoint,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import { createCachedScope } from "@checkstack/cache-utils";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { createTriageAcknowledgeAction } from "./acknowledge-action";
import { AuthApi } from "@checkstack/auth-common";
import {
  pluginMetadata,
  TRIAGE_ISSUES_CHANGED,
  triageCapabilities,
  triageContract,
  wallLinksSettingsPage } from "@checkstack/triage-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import * as schema from "./schema";
import {
  homeCoverageGapExtensionPoint,
  triageIssuesExtensionPoint,
  triageScopeExtensionPoint,
  triageTasksExtensionPoint,
  triageTimelineExtensionPoint,
  triageWallViewExtensionPoint,
} from "./extension-points";
import { createWallLinkProbeStore, createWallLinkStore } from "./wall-links";
import { createHomePreferencesStore } from "./home-preferences-store";
import { createCreatorViewResolver } from "./creator-view";
import { runTriageSweep } from "./sweep";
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
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { stateSweepJob } from "./jobs";
import { triageTourContribution } from "@checkstack/triage-common";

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
// - Home preferences (scope): Postgres (`triage_home_preferences`), one
//   row per user, so the choice follows the user across devices and the badge
//   and favicon agree everywhere.
// - Wall links: Postgres (`triage_wall_links`). The per-link read rate limit
//   and `lastUsedAt` are one atomic UPDATE on that row, so the limit holds
//   across every pod.
// - Wall-link probe counters: Postgres (`triage_wall_link_probes`), one atomic
//   upsert per `unavailable` answer, so the per-client limit holds across pods.
// - Housekeeping (expired snoozes, stale acknowledgements, old probe windows)
//   is a recurring queue job on a work-queue group: one pod runs each fire and
//   every statement is idempotent. A deleted system's rows go on the catalog's
//   work-queue system-deleted delivery.
// - The source registry and the 1 s signal debounce are pod-local but derived
//   (rebuilt identically at boot) or pure timing, never a source of truth.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(triageCapabilities));

    const registry = createTriageRegistry();
    // Set in init; a change reported before init only misses a cache that
    // cannot hold anything yet.
    let onSourceChanged:
      | ((args: { sourceId: string; systemIds?: string[] }) => void)
      | undefined;

    env.registerExtensionPoint(triageIssuesExtensionPoint, ({ plugin }) => ({
      register: (source) => {
        registry.addSource(source, plugin);
        source.subscribe?.(({ systemIds }) =>
          onSourceChanged?.({ sourceId: source.sourceId, systemIds }),
        );
      },
    }));
    env.registerExtensionPoint(triageScopeExtensionPoint, ({ plugin }) => ({
      register: (provider) => registry.addScope(provider, plugin),
      provideDirectory: (directory) => registry.setDirectory(directory, plugin),
    }));
    env.registerExtensionPoint(triageTasksExtensionPoint, ({ plugin }) => ({
      register: (source) => registry.addTaskSource(source, plugin),
    }));
    env.registerExtensionPoint(triageTimelineExtensionPoint, ({ plugin }) => ({
      register: (provider) => registry.addTimeline(provider, plugin),
    }));
    env.registerExtensionPoint(triageWallViewExtensionPoint, ({ plugin }) => ({
      register: (provider) => registry.addWallView(provider, plugin),
    }));
    env.registerExtensionPoint(homeCoverageGapExtensionPoint, ({ plugin }) => ({
      registerCoverageGap: (gap) => registry.addCoverageGap(gap, plugin),
    }));

    env.registerInit({
      clients: { auth: AuthApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        cacheManager: coreServices.cacheManager,
        signalService: coreServices.signalService,
      },
      init: async ({ clients: { auth: authClient },
        logger,
        database,
        rpc,
        rpcClient,
        cacheManager,
        signalService,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(triageTourContribution);

        const db = database as SafeDatabase<typeof schema>;

        const scope = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
          onError: (op, error) =>
            logger.warn(`cache ${op} failed: ${String(error)}`),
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
                  `signal broadcast failed: ${extractErrorMessage(error)}`,
                ),
              );
          },
        });

        // A debounced change nudge still waiting when the process shuts down is
        // sent now instead of being lost (the event bus is still up while
        // plugin hooks run). Idempotent; a no-op when nothing is pending.
        env.registerShutdownHook({
          name: "flush-triage-change-broadcast",
          timeoutMs: 3000,
          run: async () => emitter.flushPending(),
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

        const forgetSystem = (args: { systemId: string }) =>
          service.forgetSystem(args);

        const probes = createWallLinkProbeStore({ db });
        const resolveCreatorView = createCreatorViewResolver({
          authClient,
          readableSystemIds: (args) => service.readableSystemIds(args),
          cache: {
            read: ({ userId, ttlMs, load }) =>
              scope.wrap(`wall-creator:${userId}`, load, { ttlMs }),
          },
        });

        rpc.registerRouter(
          createTriageRouter({
            service,
            wallLinks: createWallLinkStore({ db }),
            probes,
            resolveCreatorView,
            homePreferences: createHomePreferencesStore({ db }),
            wallViews: (view) => registry.wallView(view),
          }),
          triageContract,
        );

        // Periodic cleanup of expired snoozes, stale acknowledgements and old
        // probe windows (previously only cleaned when someone read Home).
        env.registerJob({
          ...stateSweepJob,
          run: async ({ logger: jobLogger }) => {
            const swept = await runTriageSweep({
              service,
              probes,
              now: new Date(),
            });
            if (swept.snoozes + swept.acks + swept.probes > 0) {
              jobLogger.debug(
                `sweep removed ${swept.snoozes} snooze(s), ${swept.acks} stale acknowledgement(s), ${swept.probes} probe window(s)`,
              );
            }
          },
        });

        // The Acknowledge button on incident chat messages runs this as the
        // clicking user (so the procedure's own access rules apply).
        env
          .getExtensionPoint(notificationAcknowledgeActionExtensionPoint)
          .register(createTriageAcknowledgeAction());

        const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildTriageGuidance()) {
          guidance.register(section);
        }

        // Settings > Organization > Wall links (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [wallLinksSettingsPage] },
        });

        logger.debug("✅ Triage backend initialized");
        return { forgetSystem };
      },
      afterPluginsReady: async ({ database, logger, initResult }) => {
        const { forgetSystem } = initResult;
        const typedDb = database as SafeDatabase<typeof schema>;
        const store = createTriageAckStore({ db: typedDb });
        const wallLinks = createWallLinkStore({ db: typedDb });
        const homePreferences = createHomePreferencesStore({ db: typedDb });
        // A deleted user's personal snoozes go with them, and the wall links
        // they issued stop working (their scope was bounded by that user's view).
        env.onUserDeleted(
          async ({ userId }) => {
            await store.deleteForUser({ userId });
            await wallLinks.revokeForUser({ userId });
            await homePreferences.deleteForUser({ userId });
            logger.debug(
              `removed snoozes and revoked wall links of deleted user ${userId}`,
            );
          },
          { workerGroup: "triage-user-cleanup" },
        );

        // A deleted system's acknowledgement and every snooze of it go with
        // it. The catalog (the directory's owner) delivers the deletion once
        // per cluster; triage imports no catalog package.
        registry.directory?.onSystemDeleted?.(async ({ systemId }) => {
          await forgetSystem({ systemId });
          logger.debug(
            `removed acknowledgement and snoozes of deleted system ${systemId}`,
          );
        });
      },
    });
  },
});

export {
  homeCoverageGapExtensionPoint,
  triageIssuesExtensionPoint,
  triageScopeExtensionPoint,
  triageTasksExtensionPoint,
  triageTimelineExtensionPoint,
  triageWallViewExtensionPoint,
  createTriageChangeNotifier,
} from "./extension-points";
export type {
  TriageCoverageGap,
  TriageCoverageGapExtensionPoint,
  TriageChangeListener,
  TriageChangeNotifier,
  TriageIssueSource,
  TriageEarlySignals,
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
  TriageWallCreator,
  TriageWallViewExtensionPoint,
  TriageWallViewProvider,
  TriageWallViewRead,
} from "./extension-points";
export { withTriageNotify } from "./notify";
export {
  createGuestPrincipal,
  createSystemAccessResolver,
  filterAccessibleIds,
  gateSources,
  GUEST_PRINCIPAL_ID,
  isGuestPrincipal,
  principalGrantedRuleIds,
  type SystemAccessResolver,
} from "./gate";
export {
  signalToDraft,
  type SystemSignalInput,
} from "./legacy";
export {
  createLinkedStreamTriageSource,
  deriveLinkedStreamDrafts,
  type LinkedStreamEventMapping,
  type LinkedStreamStatusLike,
} from "./linked-streams";
