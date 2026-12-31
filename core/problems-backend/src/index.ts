import {
  createBackendPlugin,
  coreServices,
  coreHooks,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { createResourceDeletedListener } from "./resource-deleted-listener";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";
import { registerProblemsEmbedWidgets } from "./embed-widget";
import { AuthApi } from "@checkstack/auth-common";
import {
  pluginMetadata,
  problemRetentionSettings,
  problemHooks,
  problemsCapabilities,
  problemsContract,
  problemsTourContribution,
} from "@checkstack/problems-common";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { triageResponderExtensionPoint } from "@checkstack/triage-backend-api";
import * as schema from "./schema";
import {
  problemGateReaderRef,
  problemKindExtensionPoint,
  problemLinkTypeExtensionPoint,
  problemMuteSourceExtensionPoint,
} from "@checkstack/problems-backend-api";
import { createProblemsRegistry } from "./registry";
import { createProblemsService } from "./service";
import { createProblemStore, type AnnounceRemoved } from "./store";
import {
  createOutboxStore,
  dispatchOutbox,
  emitRemoved,
  type ProblemTriggerEmitter,
} from "./outbox";
import { createProblemsRouter } from "./router";
import { buildProblemsGuidance } from "./guidance";
import { findGateProblems } from "./gate-guard";
import {
  DispatchPayloadSchema,
  dispatchJobId,
  dispatchWorker,
  housekeepingJob,
  sweepJob,
  TimerPayloadSchema,
  timerJobId,
  timerWorker,
} from "./jobs";
import { hostServices } from "@checkstack/backend-api/host";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Source event ids are kept long enough to dedupe any realistic redelivery. */
const SOURCE_EVENT_RETENTION_MS = 7 * DAY_MS;
const OUTBOX_RETENTION_MS = 7 * DAY_MS;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Problems platform plugin
//
// Domain plugins define problem kinds and report conditions through
// `problemsExtensionPoint`; problems imports no domain package.
//
// State & scale:
// - Every problem, its timeline, links, the outbox and source-event dedupe
//   live in Postgres. Writers of one (kind, key) serialize on a transaction
//   advisory lock, so N pods reporting the same key produce one problem.
// - Close timers are delayed queue jobs with a deterministic id per
//   (problem, closeAt); a once-a-minute sweep (one pod per tick) closes any
//   problem whose timer was lost.
// - The outbox is drained by a queue worker and the same sweep. The triggers
//   of all waiting rows go out first, each in the transaction that stamps it;
//   then the messages, claimed one by one with FOR UPDATE SKIP LOCKED plus a
//   lease. Each send carries an idempotency key, so a crash between send and
//   stamp never sends twice.
// - The kind/link/mute registry is pod-local CODE registered identically on
//   every pod at boot; it holds no state.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(problemsCapabilities));
    const registry = createProblemsRegistry();
    const service = createProblemsService({ registry });
    env.registerService({ ref: problemGateReaderRef, impl: registry });

    // One extension point per concern, each with the single verb `register`.
    env.registerExtensionPoint({
      ref: problemKindExtensionPoint,
      create: ({ plugin }) => ({
        register: ({ kind, ...registration }) => {
          registry.addKind({ kind, registration, pluginId: plugin.pluginId });
          return service.kindHandle(kind, registration);
        },
      }),
    });
    env.registerExtensionPoint({
      ref: problemLinkTypeExtensionPoint,
      create: ({ plugin }) => ({
        register: ({ linkType, ...registration }) => {
          registry.addLinkType({ linkType, registration, pluginId: plugin.pluginId });
          return service.linkHandle(linkType, registration);
        },
      }),
    });
    env.registerExtensionPoint({
      ref: problemMuteSourceExtensionPoint,
      create: ({ plugin }) => ({
        register: (source) => {
          const muteKind = registry.addMuteSource({ source, pluginId: plugin.pluginId });
          return service.muteHandle({ muteKind });
        },
      }),
    });

    env.registerSettings({ definition: problemRetentionSettings });

    env.registerInit({
      clients: { auth: AuthApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        settings: coreServices.settings,
        auth: coreServices.auth,
        pluginIntrospection: hostServices.pluginIntrospection,
      },
      init: async ({ clients: { auth: authClient }, logger, database, rpc, settings, auth }) => {
        // Welcome-tour chapter. Registered on the backend too, so the tour
        // baseline stores a progress row for it and a brand-new user is not
        // later told "New for you: Problems".
        env.getExtensionPoint(tourChapterExtensionPoint).register(problemsTourContribution);
        const db = database as SafeDatabase<typeof schema>;
        const store = createProblemStore({ db });
        const outbox = createOutboxStore({ db });

        const defaultFollowers = async ({ ruleIds }: { ruleIds: string[] }) => {
          const lists = await Promise.all(
            ruleIds.map((accessRule) => authClient.listUsersWithAccessRule({ accessRule })),
          );
          // A user must hold EVERY rule of the gate.
          const [first = [], ...rest] = lists;
          return first.filter((userId) => rest.every((list) => list.includes(userId)));
        };

        // Automation triggers ride hooks, which can only be emitted once every
        // plugin is up. Until then the outbox is left alone (rows stay pending
        // and the next dispatch job or the minutely sweep sends them), so no
        // row is stamped without its trigger.
        let emitTrigger: ProblemTriggerEmitter | undefined;
        const drain = async () => {
          if (!emitTrigger) return { dispatched: 0, failed: 0 };
          return dispatchOutbox({ db, outbox, registry, defaultFollowers, emitTrigger, logger });
        };
        // Before every plugin is up nobody listens; on-call compares its alerts
        // with the open problems every minute and finds these gone.
        const announceRemoved: AnnounceRemoved = async ({ tx, rows }) => {
          if (emitTrigger) await emitRemoved({ tx, rows, registry, emitTrigger, now: new Date() });
        };

        const timers = env.registerWorker({
          ...timerWorker,
          payload: TimerPayloadSchema,
          handler: async ({ data: { problemId } }) => {
            const result = await store.fireTimer({
              problemId,
              now: new Date(),
            });
            if (result.outboxSeqs.length > 0) await drain();
          },
        });
        const dispatcher = env.registerWorker({
          ...dispatchWorker,
          payload: DispatchPayloadSchema,
          handler: async () => {
            await drain();
          },
        });

        service.attachRuntime({
          store,
          auth,
          now: () => new Date(),
          announceRemoved,
          userNames: async ({ ids }) => {
            const entries = await Promise.all(
              ids.map(async (userId) => {
                const found = await authClient.getUserById({ userId });
                return [userId, found ? (found.name ?? found.email) : null] as const;
              }),
            );
            return new Map(entries);
          },
          logger,
          scheduleTimer: async ({ problemId, closeAt }) => {
            await timers.enqueue({
              data: { problemId },
              jobId: timerJobId({ problemId, closeAt }),
              startDelay: Math.max(
                0,
                Math.ceil((closeAt.getTime() - Date.now()) / 1000),
              ),
            });
          },
          scheduleDispatch: async ({ problemId, seq }) => {
            await dispatcher.enqueue({
              data: { problemId },
              jobId: dispatchJobId({ problemId, seq }),
            });
          },
        });

        rpc.registerRouter({ router: createProblemsRouter({ service }), contract: problemsContract });

        // Home names the responder next to the owner team.
        env.getExtensionPoint(triageResponderExtensionPoint).register({
          respondersOf: async ({ systemIds }) =>
            new Map(
              [...(await service.respondersOfSystems({ systemIds }))].map(
                ([systemId, responder]) => [systemId, [responder]] as const,
              ),
            ),
        });

        // A deleted user is no longer anyone's responder.
        env.onUserDeleted({
          handler: async ({ userId }) => {
            const cleared = await service.clearResponderOf({ userId });
            if (cleared > 0) logger.debug(`[problems] cleared responder of ${cleared} problem(s) of deleted user ${userId}`);
          },
          workerGroup: "problems-user-cleanup",
        }
        );

        // Embed widgets owned by problems (open problems on an entity section
        // and on the home page). Buffered behind the point until embed-backend
        // registers it.
        registerProblemsEmbedWidgets(env.getExtensionPoint(widgetExtensionPoint));

        env.registerJob({
          ...sweepJob,
          run: async ({ logger: jobLogger }) => {
            const now = new Date();
            const due = await store.dueProblemIds({ now, limit: 500 });
            for (const problemId of due) {
              await store.fireTimer({ problemId, now });
            }
            // Mutes that ended without an `ended` call (or whose call failed).
            await service.reconcileMutes({ limit: 500 });
            const { dispatched, failed } = await drain();
            if (due.length + dispatched + failed > 0) {
              jobLogger.debug(
                `[problems] sweep closed ${due.length} due problem(s), dispatched ${dispatched}, failed ${failed}`,
              );
            }
          },
        });

        env.registerJob({
          ...housekeepingJob,
          run: async ({ logger: jobLogger }) => {
            const now = Date.now();
            const { retentionDays } = await settings.get(problemRetentionSettings);
            const removed = await store.sweepRetention({
              before: new Date(now - retentionDays * DAY_MS),
              batch: 500,
            });
            await store.sweepSourceEvents({ before: new Date(now - SOURCE_EVENT_RETENTION_MS) });
            await store.sweepOutbox({ before: new Date(now - OUTBOX_RETENTION_MS) });
            if (removed > 0) jobLogger.info(`[problems] retention removed ${removed} closed problem(s)`);
          },
        });

        const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildProblemsGuidance()) {
          guidance.register(section);
        }

        logger.debug("✅ Problems backend initialized");
        return {
          store,
          announceRemoved,
          bindTriggerEmitter: (emitter: ProblemTriggerEmitter) => {
            emitTrigger = emitter;
          },
        };
      },
      afterPluginsReady: async ({ logger, initResult, emitHook, onHook, pluginIntrospection }) => {
        const { store, announceRemoved, bindTriggerEmitter } = initResult;
        bindTriggerEmitter(({ event, payload, occurredAt, tx }) =>
          emitHook({ hook: problemHooks[event], payload, occurredAt, tx }),
        );

        // Boot guard: every gate names rules and types that exist here.
        const issues = findGateProblems({
          gates: [
            ...registry.kinds().map(({ kind }) => ({ id: kind.id, gate: kind.gate })),
            ...registry
              .linkTypes()
              .map(({ linkType }) => ({ id: linkType.id, gate: linkType.gate })),
            ...registry.muteGates(),
          ],
          registeredRuleIds: new Set(pluginIntrospection.getAllAccessRules().map((rule) => rule.id)),
          registeredResourceTypes: new Set(
            pluginIntrospection.getResourceKinds().map((kind) => kind.resourceType),
          ),
        });
        if (issues.length > 0) {
          throw new Error(`Problem kind gates are invalid:\n${issues.join("\n")}`);
        }

        // A deleted system's problems go with it. The durable
        // `core.resource.deleted` hook, delivered work-queue style: once per
        // cluster, retried, unsubscribed when this plugin is uninstalled.
        onHook({
          hook: coreHooks.resourceDeleted,
          listener: createResourceDeletedListener({
            deleteForSystem: ({ systemId }) => store.deleteForSystem({ systemId, announce: announceRemoved }),
            logger,
          }),
          options: { mode: "work-queue", workerGroup: "problems-system-deleted", staleAfterSeconds: "never" },
        });
      },
    });
  },
});
