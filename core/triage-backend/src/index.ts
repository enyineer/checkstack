import { notificationAcknowledgeActionExtensionPoint } from "@checkstack/notification-backend-api";
import { createResourceDeletedListener } from "./resource-deleted-listener";
import {
  createBackendPlugin,
  coreServices,
  coreHooks,
  publicPathExtensionPoint,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import { createCachedScope } from "@checkstack/cache-utils";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { createTriageAcknowledgeAction } from "./acknowledge-action";
import { AuthApi } from "@checkstack/auth-common";
import {
  pluginMetadata,
  TRIAGE_ISSUES_CHANGED,
  triageCapabilities,
  triageContract,
  TriageApi,
  triageRoutes,
  wallLinksSettingsPage } from "@checkstack/triage-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import * as schema from "./schema";
import { triageSystemDirectoryExtensionPoint } from "@checkstack/triage-backend-api/host";
import { createSystemAccessResolver, triageAcknowledgeExtensionPoint, triageCoverageGapExtensionPoint, triageIssueSourceExtensionPoint, triageResponderExtensionPoint, triageScopeExtensionPoint, triageTaskSourceExtensionPoint, triageTimelineExtensionPoint, triageWallViewExtensionPoint } from "@checkstack/triage-backend-api";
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
import { createTriageRouter } from "./router";
import { buildTriageGuidance } from "./guidance";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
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

    env.registerExtensionPoint({
      ref: triageIssueSourceExtensionPoint,
      create: ({ plugin }) => ({
        register: (source) => {
          // The change subscription returns its unsubscribe; the registry calls
          // it when the contributing plugin is uninstalled.
          const unsubscribe = source.subscribe?.(({ systemIds }) =>
            onSourceChanged?.({ sourceId: source.id, systemIds }),
          );
          registry.addSource({ source, owner: plugin, unsubscribe });
        },
      }),
    });
    env.registerExtensionPoint({
      ref: triageScopeExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) => registry.addScope({ provider, owner: plugin }),
      }),
    });
    env.registerExtensionPoint({
      ref: triageSystemDirectoryExtensionPoint,
      create: ({ plugin }) => ({
        register: (directory) => registry.setDirectory({ directory, owner: plugin }),
      }),
    });
    env.registerExtensionPoint({
      ref: triageResponderExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) =>
          registry.addResponderProvider({ provider, owner: plugin }),
      }),
    });
    env.registerExtensionPoint({
      ref: triageTaskSourceExtensionPoint,
      create: ({ plugin }) => ({
        register: (source) => registry.addTaskSource({ source, owner: plugin }),
      }),
    });
    env.registerExtensionPoint({
      ref: triageTimelineExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) => registry.addTimeline({ provider, owner: plugin }),
      }),
    });
    env.registerExtensionPoint({
      ref: triageWallViewExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) => registry.addWallView({ provider, owner: plugin }),
      }),
    });
    env.registerExtensionPoint({
      ref: triageCoverageGapExtensionPoint,
      create: ({ plugin }) => ({
        register: (gap) => registry.addCoverageGap({ gap, owner: plugin }),
      }),
    });
    // The acknowledge handle is bound once triage has initialized; a domain
    // plugin calls it from a handler, never from its own `register`.
    let acknowledgeAs:
      | ((args: { userId: string; systemId: string; note?: string }) => Promise<void>)
      | undefined;
    env.registerExtensionPoint({
      ref: triageAcknowledgeExtensionPoint,
      create: () => ({
        acknowledgeAs: async (args) => {
          if (!acknowledgeAs) {
            throw new Error(
              "triage is not initialized yet: acknowledgeAs is available from a handler or afterPluginsReady",
            );
          }
          await acknowledgeAs(args);
        },
      }),
    });

    env.registerInit({
      clients: { auth: AuthApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        rpcClientAsUser: hostServices.rpcClientAsUser,
        cacheManager: coreServices.cacheManager,
        signalService: coreServices.signalService,
      },
      init: async ({ clients: { auth: authClient },
        logger,
        database,
        rpc,
        rpcClient,
        rpcClientAsUser,
        cacheManager,
        signalService,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(triageTourContribution);
        // The wall is read-only and made for screens and signage pages.
        env
          .getExtensionPoint(publicPathExtensionPoint)
          .allowFraming({ pathPrefix: resolveRoute(triageRoutes.routes.wall) });

        const db = database as SafeDatabase<typeof schema>;

        const scope = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
          onError: ({ op, error }) =>
            logger.warn(`cache ${op} failed: ${String(error)}`),
        });
        const cache: TriageSourceCache = {
          read: ({ sourceId, ttlMs, load }) =>
            scope.wrap({ key: `source:${sourceId}`, loader: load, ttlMs }),
          evict: ({ sourceId }) => scope.invalidate({ key: `source:${sourceId}` }),
        };

        const emitter = createDebouncedEmitter({
          delayMs: SIGNAL_DEBOUNCE_MS,
          emit: (payload) => {
            void signalService
              .broadcast({ signal: TRIAGE_ISSUES_CHANGED, payload })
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

        // The same procedure, the same authorization and the same hook as the
        // Acknowledge button: the call runs AS the user.
        acknowledgeAs = async ({ userId, systemId, note }) => {
          const asUser = await rpcClientAsUser({ userId });
          await asUser
            .forPlugin(TriageApi)
            .acknowledgeSystem({
              systemId,
              // The caller answered an alert of its own.
              source: "alert",
              ...(note === undefined ? {} : { note }),
            });
        };

        const probes = createWallLinkProbeStore({ db });
        const resolveCreatorView = createCreatorViewResolver({
          authClient,
          readableSystemIds: (args) => service.readableSystemIds(args),
          cache: {
            read: ({ userId, ttlMs, load }) =>
              scope.wrap({ key: `wall-creator:${userId}`, loader: load, ttlMs }),
          },
        });

        rpc.registerRouter({
          router: createTriageRouter({
            service,
            wallLinks: createWallLinkStore({ db }),
            probes,
            resolveCreatorView,
            homePreferences: createHomePreferencesStore({ db }),
            wallViews: (view) => registry.wallView(view),
          }),
          contract: triageContract,
        }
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
      afterPluginsReady: async ({ database, logger, initResult, onHook }) => {
        const { forgetSystem } = initResult;
        const typedDb = database as SafeDatabase<typeof schema>;
        const store = createTriageAckStore({ db: typedDb });
        const wallLinks = createWallLinkStore({ db: typedDb });
        const homePreferences = createHomePreferencesStore({ db: typedDb });
        // A deleted user's personal snoozes go with them, and the wall links
        // they issued stop working (their scope was bounded by that user's view).
        env.onUserDeleted({
          handler: async ({ userId }) => {
            await store.deleteForUser({ userId });
            await wallLinks.revokeForUser({ userId });
            await homePreferences.deleteForUser({ userId });
            logger.debug(
              `removed snoozes and revoked wall links of deleted user ${userId}`,
            );
          },
          workerGroup: "triage-user-cleanup",
        }
        );

        // A deleted system's acknowledgement and every snooze of it go with
        // it. The catalog announces the deletion on a durable, cluster-wide
        // hook (once per cluster, retried); `onHook` unsubscribes it when
        // triage is uninstalled.
        onHook({
          hook: coreHooks.resourceDeleted,
          listener: createResourceDeletedListener({ forgetSystem, logger }),
          options: { mode: "work-queue", workerGroup: "triage-system-cleanup", staleAfterSeconds: "never" },
        });

        // A kind that references another plugin's kind nobody installed simply
        // never matches; a typo would too, so say so once at boot.
        for (const { kind, references } of registry.danglingKinds()) {
          logger.debug(
            `triage issue kind ${kind} references ${references}, which no installed source declares`,
          );
        }
      },
    });
  },
});
