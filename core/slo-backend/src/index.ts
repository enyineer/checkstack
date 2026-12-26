import { notificationFollowExtensionPoint, notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import {
  dashboardBlockExtensionPoint,
} from "@checkstack/dashboards-backend-api";
import { sloObjectivesSnapshotReader } from "./dashboard-snapshot-readers";
import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import { z } from "zod";
import {
  createTriageChangeNotifier,
  triageIssueSourceExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
import { catalogSystemResource } from "@checkstack/catalog-common";
import {
  sloResource,
  sloCapabilities,
  pluginMetadata,
  sloContract,
  SloApi,
  sloRoutes,
  AchievementTypeSchema,
  sloObjectivesDataSourceSpec,
  SLO_STATUS_CHANGED,
  sloHooks,
} from "@checkstack/slo-common";
import {
  createBackendPlugin,
  coreServices,
  containsPattern,
  namesToResources,
} from "@checkstack/backend-api";
import { inArray, ilike } from "drizzle-orm";
import {
  automationTemplateExtensionPoint,
  automationOutcomeExtensionPoint,
  automationTriggerExtensionPoint,
  defineTrigger,
  entityExtensionPoint,
  type EntityHandle,
} from "@checkstack/automation-backend-api";
import { entityRef } from "@checkstack/automation-common";
import { sloAutomationTemplates } from "./automation-templates";
import { SLO_TRIGGER_IDS } from "./trigger-ids";
import { SloService } from "./service";
import { SloEngine } from "./slo-engine";
import { createRouter } from "./router";
import { createSloCache } from "./cache";
import { setLinksChangedHook } from "./links-changed";
import { setObjectiveDeletedHook } from "./objective-deleted";
import { buildSloBreachProblemDispatch, sloBreachProblemReport } from "./problems";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import { DependencyApi } from "@checkstack/dependency-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import {
  IncidentApi,
  incidentHooks,
} from "@checkstack/incident-common";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
  defineSituationRelay,
  systemHubExtensionPoint,
  withSystemSituationRelay,
} from "@checkstack/catalog-backend-api";
import { createSloHubContributor, SLO_HUB_SOURCE_ID } from "./system-hub";
import {
  HEALTH_ENTITY_KIND,
  classifyHealthChange,
} from "@checkstack/healthcheck-backend-api";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  sloEntity as sloEntityType,
  createSloBudgetWriter,
  createSloEntityRead,
  reevaluateOpenDowntimeBudgets,
  sloEntityLockKey,
  type SloEntitySerializer,
  type SloEntityState,
} from "./slo-entity";
import { runDailySnapshotJob } from "./streak-calculator";
import {
  dailySnapshotJob,
  openDowntimeBudgetJob,
  weeklyDigestJob,
} from "./jobs";
import { runWeeklyDigest } from "./weekly-digest";
import { registerSloOutcomes } from "./automation-outcomes";
import { AuthApi } from "@checkstack/auth-common";
import type { InferClient } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  NotificationApi,
  targetToRegistration,
} from "@checkstack/notification-common";
import {
  SLO_DIGEST_RESOURCE,
  sloDigestAlertType,
  sloBreachAlertType,
  sloBreachProblem,
  sloDigestTarget,
} from "@checkstack/slo-common";
import {
  createSloDigestAccessResolver,
  deliverSloDigest,
} from "./digest-notification";
import { evaluateAchievements } from "./achievement-evaluator";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";
import { registerSloGitOpsKinds } from "./slo-gitops-kinds";
import { createSloObjectiveWrites, deleteObjectivesOfSystem } from "./objective-writes";
import {
  assignedChecksFromHealthCheckApi,
  checkNamesFromHealthCheckApi,
} from "./check-assignment";
import { createSloTriageSource } from "./triage-source";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { sloTourContribution } from "@checkstack/slo-common";
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";
import { registerSloEmbedWidgets } from "./embed-widget";

// =============================================================================
// Integration Event Payload Schemas
// =============================================================================

// NOTE: The `budget.warning` / `.critical` / `.exhausted` and
// `streak.broken` trigger payload schemas were removed (§9.2). Those four
// thresholds are now authored as reactive `numeric_state` conditions over
// the `slo` entity's `budgetRemainingPercent` / `currentStreak`, not as
// pre-baked event triggers. The hooks they fronted were never emitted by
// the engine (inert), so removing the trigger registrations is behavior-
// preserving.

const sloAchievementUnlockedPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  achievement: AchievementTypeSchema,
});

const sloWeeklyDigestPayloadSchema = z.object({
  totalObjectives: z.number(),
  breachingCount: z.number(),
  atRiskCount: z.number(),
  healthyCount: z.number(),
  topPerformers: z.array(
    z.object({
      systemName: z.string(),
      availability: z.number(),
      streakDays: z.number(),
    }),
  ),
  worstPerformers: z.array(
    z.object({
      systemName: z.string(),
      availability: z.number(),
      budgetRemainingPercent: z.number(),
    }),
  ),
});

// `incidentHooks` (incident-common: created/updated/resolved/deleted) fire on
// EVERY incident write, incl. override changes. Consumed with `work-queue`
// delivery so the downtime reconcile runs exactly once per cluster (like the
// health handlers). The reconcile is idempotent, so a missed delivery
// self-heals on the next event.

// =============================================================================
// Plugin Definition
// =============================================================================

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Team access inheritance: an SLO follows its system. Configuration kind
    // (an objective has exactly one system, so any/every coincide): a Viewer on
    // the system reads it, an Editor changes it, and an objective of a private
    // system is hidden from global readers without a team role.
    const sloRegistration = env.registerResource({
      resource: sloResource,
      inherits: { parent: catalogSystemResource, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(sloCapabilities));

    // ─── Problems: "SLO missed" ─────────────────────────────────────────
    // Every published budget evaluation reports the objective's condition;
    // the problems platform owns the lifecycle and calls `notify` from its
    // outbox for the messages that are due.
    let problemNotifications: InferClient<typeof NotificationApi> | undefined;
    // The kind is registered in init (register() only declares).

    const triageNotifier = createTriageChangeNotifier();
    // The same broadcast also re-announces the system hub situation of the
    // objective's system, so an open system page refreshes its SLO section.
    const notifyingSignals = (
      signalService: Parameters<typeof withTriageNotify>[0]["signalService"],
    ) =>
      withSystemSituationRelay({
        signalService: withTriageNotify({
          signalService,
          signals: [SLO_STATUS_CHANGED],
          notifier: triageNotifier,
        }),
        relays: [
          defineSituationRelay({
            signal: SLO_STATUS_CHANGED,
            sourceId: SLO_HUB_SOURCE_ID,
            systemIds: (payload) => [payload.systemId],
          }),
        ],
      });

    env.registerInit({
      clients: { dependency: DependencyApi, healthCheck: HealthCheckApi, incident: IncidentApi, maintenance: MaintenanceApi, auth: AuthApi, notification: NotificationApi, catalog: CatalogApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        signalService: coreServices.signalService,
        rpcClient: coreServices.rpcClient,
        cacheManager: coreServices.cacheManager,
        eventBus: coreServices.eventBus,
        advisoryLock: coreServices.advisoryLock,
      },
      init: async ({
        clients: { auth: authClient },
        logger,
        database,
        rpc,
        signalService: rawSignalService,
        rpcClient,
        cacheManager,
        eventBus,
        advisoryLock,
      }) => {
        logger.debug("🔧 Initializing SLO Backend...");
        const breachProblems = env
          .getExtensionPoint(problemKindExtensionPoint)
          .register({ kind: sloBreachProblem,
            notify: async (context) => {
              if (!problemNotifications) {
                throw new Error("Notification client not ready yet; the outbox retries");
              }
              await problemNotifications.notifyFollowers(
                buildSloBreachProblemDispatch({ context }),
              );
            },
          });
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(sloTourContribution);
        // Describe this plugin's dashboard building blocks to AI agents.
        // ... with its wall-screen snapshot reader, so a dashboard wall link can show it.
        env.getExtensionPoint(dashboardBlockExtensionPoint).register({
          kind: "dataSource",
          ...sloObjectivesDataSourceSpec,
          snapshot: sloObjectivesSnapshotReader,
        });

        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );

        automationTriggers.register(
          defineTrigger({
            id: SLO_TRIGGER_IDS.achievementUnlocked,
            label: "SLO achievement unlocked",
            description:
              "Fired when a system unlocks a new reliability achievement",
            category: "SLO",
            payloadSchema: sloAchievementUnlockedPayloadSchema,
            hook: sloHooks.achievementUnlocked,
            contextKey: ({ payload: p }) => p.systemId,
          }),
        );

        automationTriggers.register(
          defineTrigger({
            id: SLO_TRIGGER_IDS.weeklyDigest,
            label: "SLO weekly digest",
            description:
              "Weekly summary of SLO performance across all systems (Monday 09:00 UTC)",
            category: "SLO",
            payloadSchema: sloWeeklyDigestPayloadSchema,
            hook: sloHooks.weeklyDigestGenerated,
          }),
        );

        // Ready-made automations for the template gallery.
        const automationTemplates = env.getExtensionPoint(
          automationTemplateExtensionPoint,
        );
        for (const template of sloAutomationTemplates) {
          automationTemplates.register(template);
        }

        // The weekly digest is the "SLO digest" alert type about the single
        // "All SLOs" resource; only global SLO readers may follow and receive
        // it (it names systems across every objective).
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(sloDigestTarget);
        follows.registerAlertType(sloDigestAlertType);
        follows.registerAlertType(sloBreachAlertType);
        env
          .getExtensionPoint(notificationResourceAccessExtensionPoint)
          .register(createSloDigestAccessResolver({ authClient }));

        // Triage issue source (Home + the AI `system.issues` tool). Every
        // SLO_STATUS_CHANGED broadcast (router edits and the engine's breach /
        // budget transitions, in init AND afterPluginsReady) also tells triage
        // its SLO issues may have changed.
        const triageIssuesExt = env.getExtensionPoint(triageIssueSourceExtensionPoint);
        const signalService = notifyingSignals(rawSignalService);

        const typedDb = database as SafeDatabase<typeof schema>;
        const service = new SloService(typedDb);
        const engine = new SloEngine({
          service,
          signalService,
          logger,
          advisoryLock,
        });

        // ─── Reactive `slo` entity (§10.7, §9.2) ───────────────────────────
        // The SLO budget IS the entity. The former `budget.warning/.critical/
        // .exhausted` + `streak.broken` triggers are removed — those thresholds
        // are now authored as `numeric_state` conditions over
        // `state.slo.<objectiveId>.budgetRemainingPercent` / `currentStreak`.
        // The deriver fires no legacy events; it exists so `slo` is a known
        // reactive kind (scope + wake resolution).
        //
        // PLUGIN-BACKED + COMPUTED (Model B): there is NO framework `entity_state`
        // row. `read` assembles each objective's view by reading `slo_streaks` +
        // `slo_objectives` and COMPUTING `budgetRemainingPercent` via the engine
        // (see `createSloEntityRead`). No `indexes` — those only apply to
        // store-backed kinds, and a plugin-backed kind keeps its state in its own
        // tables. The `read` closure resolves the service + engine set by
        // afterPluginsReady (the daily job is the only mutation site).
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const sloEntity: EntityHandle<SloEntityState> =
          entityPoint.defineEntity({
          ...sloEntityType,
          read: (ids) => createSloEntityRead({ service, engine })(ids),
        });
        // Outcome trigger / condition over the `slo` entity ("Error budget
        // drops below X%").
        registerSloOutcomes({
          outcomes: env.getExtensionPoint(automationOutcomeExtensionPoint),
          deps: {
            listObjectiveIdsBySystems: (systemIds) =>
              service.listObjectiveIdsBySystems(systemIds),
            getBudgetEvaluations: (objectiveIds) =>
              service.getBudgetEvaluations(objectiveIds),
          },
        });
        // Event-sourced history is NOT the live entity (§5): downtime events +
        // daily snapshots are append-only records, the budget/streak is the
        // reactive entity.
        entityPoint.declareNonReactiveState({
          table: "slo_downtime_events",
          reason: "bookkeeping",
          note: "Append-only downtime history. The live values are computed from it.",
        });
        entityPoint.declareNonReactiveState({
          table: "slo_daily_snapshots",
          reason: "bookkeeping",
          note: "Append-only daily values for the trend chart. The live values are computed on read.",
        });
        // ─── GitOps Entity Kind Registration ─────────────────────────────
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        // ONE objective write path for the router AND the GitOps kind, so
        // validation and side effects (reconcile, cache, broadcast) match.
        const cache = createSloCache({ cacheManager, logger });
        const objectiveWrites = createSloObjectiveWrites({
          emitHook: (args) => eventBus.emit(args),
          service,
          engine,
          cache,
          signalService,
          listAssignedCheckIds: assignedChecksFromHealthCheckApi({ rpcClient }),
        });
        registerSloGitOpsKinds({
          kindRegistry,
          getWrites: () => objectiveWrites,
        });


        // Team access inheritance: an SLO follows its system. Configuration
        // kind (an objective has exactly one system, so any/every coincide): a
        // Viewer on the system reads it, an Editor changes it, and an objective
        // of a private system is hidden from global readers without a team
        // role. Every service instance (router, GitOps, system deletion)
        // announces committed link changes through the hook.
        sloRegistration.provide({
          links: {
            parentsOf: ({ childIds }) =>
              service.listSystemIdsByObjective(childIds),
            childrenOf: ({ parentIds }) =>
              service.listObjectiveIdsBySystems(parentIds),
          },
        });
        setLinksChangedHook(() => sloRegistration.linksChanged());
        setObjectiveDeletedHook(async ({ objectiveId }) => {
          await breachProblems.deleteForSubject({ objectiveId });
        });

        const router = createRouter({
          service,
          engine,
          rpcClient,
          cache,
          writes: objectiveWrites,
        });
        rpc.registerRouter({ router, contract: sloContract });
        registerSloEmbedWidgets(env.getExtensionPoint(widgetExtensionPoint));

        // Resolve/search SLO objectives by name for the Teams admin UI (team
        // grants are stored as opaque slo.slo:<objectiveId> rows). The
        // objectives table has no human label column, so the owning system id
        // is used as the display name.
        sloRegistration.provide({
          resolver: {
          resolve: async ({ ids }) => {
            if (ids.length === 0) return namesToResources({ names: new Map() });
            const rows = await typedDb
              .select({
                id: schema.sloObjectives.id,
                name: schema.sloObjectives.systemId,
              })
              .from(schema.sloObjectives)
              .where(inArray(schema.sloObjectives.id, ids));
            return namesToResources({ names: new Map(rows.map((r) => [r.id, r.name])) });
          },
          search: async ({ query, limit }) => {
            const rows = await typedDb
              .select({
                id: schema.sloObjectives.id,
                name: schema.sloObjectives.systemId,
              })
              .from(schema.sloObjectives)
              .where(ilike(schema.sloObjectives.systemId, containsPattern(query)))
              .limit(limit);
            return { items: rows };
          },
          },
        });

        // Contribute breaching/degraded/at-risk SLOs to triage. Triage gates
        // them on `slo.read` (global rule or a team grant on the objective),
        // reads every objective globally from `slo_objectives`, and derives
        // issues via the same shared deriver the frontend filler uses.
        triageIssuesExt.register(
          createSloTriageSource({ service, engine, notifier: triageNotifier }),
        );

        // System hub: breaching / at-risk SLOs of one system, served by the
        // SAME cached per-system read as `slo.getObjectivesForSystem` (a
        // trusted self-call; the hub already enforced system readability,
        // which is exactly that endpoint's parent gate).
        const sloSelfClient = rpcClient.forPlugin(SloApi);
        env.getExtensionPoint(systemHubExtensionPoint).register(
          createSloHubContributor({
            getObjectivesForSystem: (systemId) =>
              sloSelfClient.getObjectivesForSystem({ systemId }),
          }),
        );

        // Register command palette entries
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "create-slo",
              label: "New SLO",
              subtitle: "Define a new Service Level Objective",
              icon: "Target",
              route: resolveRoute(sloRoutes.routes.create),
              gate: { procedure: sloContract.createObjective },
            },
            {
              id: "manage-slos",
              label: "Manage SLOs",
              subtitle: "View and configure Service Level Objectives",
              icon: "Target",
              shortcuts: ["meta+shift+l", "ctrl+shift+l"],
              route: resolveRoute(sloRoutes.routes.overview),
              gate: { procedure: sloContract.getObjective },
            },
          ],
        });

        logger.debug("✅ SLO Backend initialized.");
        return { sloEntity, sharedEngine: engine, breachProblems, cache };
      },

      afterPluginsReady: async ({ clients: { dependency: dependencyClient, healthCheck: healthCheckClient, maintenance: maintenanceClient, incident: incidentClient, notification: notificationClient, catalog: catalogClient },
        database,
        logger,
        emitHook,
        signalService: rawSignalService,
        eventBus,
        advisoryLock,
        initResult,
      }) => {
        const { sloEntity, sharedEngine, breachProblems, cache } = initResult;
        problemNotifications = notificationClient;
        const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);
        const typedDb = database as SafeDatabase<typeof schema>;
        const signalService = notifyingSignals(rawSignalService);
        const service = new SloService(typedDb);
        const engine = new SloEngine({
          service,
          signalService,
          logger,
          advisoryLock,
        });


        /**
         * Resolve a system's planned maintenance windows for SLO error-budget
         * exclusion (opt-in per objective via `excludeMaintenanceWindows`). The
         * SLO budget window is TRAILING, so this queries by TIME-RANGE OVERLAP
         * over `[from, to]` and INCLUDES already-completed windows (the RPC
         * excludes only `cancelled`). Using the active-only bulk RPC here would
         * miss "last night's planned maintenance" the moment it completes and
         * make consumed budget jump non-monotonically. The engine subtracts the
         * portion of downtime overlapping each returned window. Set on BOTH
         * engine instances so the read path (router) and the daily snapshot /
         * recovery path agree. Fails open (empty list) if the RPC is
         * unavailable, so an SLO read never breaks.
         */
        const maintenanceWindowsResolver = async ({
          systemId,
          from,
          to,
        }: {
          systemId: string;
          from: Date;
          to: Date;
        }) => {
          try {
            const { maintenances } =
              await maintenanceClient.getMaintenanceWindowsForRange({
                systemIds: [systemId],
                from,
                to,
              });
            return (maintenances[systemId] ?? []).map((m) => ({
              startAt: m.startAt,
              endAt: m.endAt,
              status: m.status,
            }));
          } catch (error) {
            logger.warn(
              `SLO: failed to resolve maintenance windows for system ${systemId}`,
              { error },
            );
            return [];
          }
        };
        sharedEngine.setMaintenanceWindowsResolver(maintenanceWindowsResolver);
        engine.setMaintenanceWindowsResolver(maintenanceWindowsResolver);

        // Which check an SLO measures, by name, on every surface that shows it.
        const checkNames = checkNamesFromHealthCheckApi({ healthCheckClient, cache, logger });
        sharedEngine.setCheckNamesResolver(checkNames);
        engine.setCheckNamesResolver(checkNames);

        /**
         * EFFECTIVE system health: the healthcheck `getSystemHealthStatus` RPC
         * folds active incident overrides (worst-wins), so an incident-forced
         * unhealthy/degraded status counts as "down" here. This is what makes the
         * open/close decisions incident-aware WITHOUT a second data source: an
         * incident-only open event reads as ongoing, checks-recovery does not
         * close while an incident is still active, and incident-resolve does not
         * close while checks are still down. Set on BOTH engine instances so the
         * router (sharedEngine) reconcile/reads AND the event-driven engine
         * (handleSystemDown/Up + the incident channel) agree. Fails open
         * (healthy) so an SLO read/close never breaks on a transient RPC error.
         */
        const getEffectiveSystemHealth = async (systemId: string) => {
          try {
            const status = await healthCheckClient.getSystemHealthStatus({
              systemId,
            });
            logger.debug(
              `SLO reconcile: System ${systemId} health status = ${status.status}`,
            );
            return { isHealthy: status.status === "healthy" };
          } catch (error) {
            logger.warn(
              `SLO reconcile: Failed to get health status for system ${systemId}`,
              { error },
            );
            // Default to healthy if we can't determine status
            return { isHealthy: true };
          }
        };
        sharedEngine.setHealthStatusCallback(getEffectiveSystemHealth);
        engine.setHealthStatusCallback(getEffectiveSystemHealth);

        /**
         * Incident-override LABELING resolver: reports whether an incident
         * currently forces a health override onto a system
         * (`IncidentApi.getActiveHealthOverrides`). Used ONLY to label a new
         * downtime event's `source` (the open/close DECISIONS use effective
         * health above). Fails open to "not active" — a labeling default, never a
         * close decision. Set on both engines (router reconcileObjective + the
         * event-driven incident channel).
         */
        const isIncidentOverrideActive = async ({
          systemId,
        }: {
          systemId: string;
        }) => {
          try {
            const { overrides } = await incidentClient.getActiveHealthOverrides({
              systemIds: [systemId],
            });
            return { active: (overrides[systemId]?.length ?? 0) > 0 };
          } catch (error) {
            logger.warn(
              `SLO: failed to read incident overrides for system ${systemId}`,
              { error },
            );
            return { active: false };
          }
        };
        sharedEngine.setIncidentOverrideResolver(isIncidentOverrideActive);
        engine.setIncidentOverrideResolver(isIncidentOverrideActive);

        /**
         * Resolve a system's ACTUAL recovery time for missed-recovery
         * reconciliation: the earliest healthy run on/after `since` from the
         * healthcheck run history. This lets the engine CLOSE an orphaned
         * downtime window at the true recovery instant (preserving the genuine
         * downtime) instead of deleting it. Returns null when no healthy run is
         * found (e.g. history pruned) — the caller then falls back to deleting
         * the unprovable window. Set on BOTH engines: the router self-heals on
         * read, and the daily streak job self-heals in the background — the
         * latter runs on `engine`, which now also has the health callback, so
         * without this resolver its orphan reconcile would DELETE recoverable
         * downtime instead of closing it at the true recovery time.
         */
        const resolveRecoveryTime = async ({
          systemId,
          since,
        }: {
          systemId: string;
          since: Date;
        }) => {
          try {
            const { runs } = await healthCheckClient.getHistory({
              systemId,
              startDate: since,
              statusFilter: ["healthy"],
              limit: 1,
              sortOrder: "asc",
            });
            const first = runs[0];
            return first ? new Date(first.timestamp) : null;
          } catch (error) {
            logger.warn(
              `SLO reconcile: failed to resolve recovery time for system ${systemId}`,
              { error },
            );
            return null;
          }
        };
        sharedEngine.setRecoveryTimeResolver(resolveRecoveryTime);
        engine.setRecoveryTimeResolver(resolveRecoveryTime);

        // The `slo` entity reports the PUBLISHED budget. Every downtime write
        // (open / close / split / orphan close), the open-downtime job below
        // and the daily snapshot re-evaluate the live budget and publish it
        // through `handle.mutate`, so "Error budget drops below X%" sees the
        // crossing. The live budget is computed outside the lock (it issues
        // RPCs); only the publish (prev snapshot, write, diff, emit) is
        // serialized per objective, so two evaluations emit one transition.
        const serializeSloEntity: SloEntitySerializer = ({ objectiveId, fn }) =>
          advisoryLock.withXactLock({ key: sloEntityLockKey(objectiveId), fn });
        const budgetWriter = createSloBudgetWriter({
          getHandle: () => sloEntity,
          service,
          computeLiveBudget: async ({ objectiveId }) => {
            const objective = await service.getObjective({ id: objectiveId });
            if (!objective) return;
            const status = await sharedEngine.computeStatus({ objective });
            return {
              budgetRemainingPercent: status.errorBudgetRemainingPercent,
              availability: status.currentAvailability,
            };
          },
          serialize: serializeSloEntity,
          onPublished: async ({ objectiveId, budgetRemainingPercent, availability, evaluatedAt }) => {
            const objective = await service.getObjective({ id: objectiveId });
            if (!objective) return;
            const system = await catalogClient.getSystem({ systemId: objective.systemId });
            await breachProblems.report(
              sloBreachProblemReport({
                objective,
                systemName: system?.name ?? "Unknown system",
                checkName: await sharedEngine.getCheckName({ objective }),
                budgetRemainingPercent,
                availability,
                evaluatedAt,
              }),
            );
          },
          onError: (error) =>
            logger.warn("SLO: failed to publish the error budget to the slo entity", {
              error,
            }),
        });
        sharedEngine.setBudgetWriter(budgetWriter.write);
        engine.setBudgetWriter(budgetWriter.write);

        env.registerJob({
          ...openDowntimeBudgetJob,
          run: async ({ logger: jobLogger }) => {
            await reevaluateOpenDowntimeBudgets({
              listObjectiveIds: () => service.listObjectiveIdsWithOpenDowntime(),
              publish: budgetWriter.publish,
              onError: ({ objectiveId, error }) =>
                jobLogger.warn(
                  `SLO ${objectiveId}: open-downtime budget re-evaluation failed`,
                  { error },
                ),
            });
          },
        });

        /**
         * Helper: check upstream health status via RPC loopback.
         * Injected as a callback into the engine for testability.
         */
        const getUpstreamHealthStatus = async ({
          upstreamSystemId,
        }: {
          upstreamSystemId: string;
        }) => {
          try {
            const healthStatus = await healthCheckClient.getSystemHealthStatus({
              systemId: upstreamSystemId,
            });
            return {
              isHealthy: healthStatus.status === "healthy",
              systemName: upstreamSystemId,
            };
          } catch {
            // Fail-open: if we can't check upstream, assume healthy
            return { isHealthy: true, systemName: upstreamSystemId };
          }
        };

        /**
         * Helper: get downstream dependents of a system.
         */
        const getDownstreamSystemIds = async (
          systemId: string,
        ): Promise<string[]> => {
          try {
            const result = await dependencyClient.listSystemDependencies({
              systemId,
              direction: "downstream",
            });
            return result.dependencies.map((d) => d.sourceSystemId);
          } catch {
            return [];
          }
        };

        // Cross-plugin consumers now react to the reactive `health` /
        // `catalog-system` ENTITY changes via `onEntityChanged` instead of
        // the (being-removed) directional hooks (§10.7). `classifyHealthChange`
        // reproduces the exact degraded/recovered transition predicate the
        // old `systemDegraded` / `systemHealthy` hooks fired on. Each
        // consumer keeps `work-queue` delivery with its original
        // `workerGroup`: these are side-effecting writes (open/close downtime,
        // achievements, cleanup) that must run exactly once per cluster — not
        // per-instance — so broadcast would double-apply them.

        // =====================================================================
        // Perspective 1: System goes DOWN — open downtime events
        // =====================================================================
        onEntityChanged({
          kind: HEALTH_ENTITY_KIND,
          handler: async (change) => {
            const { systemId, degraded, previousStatus, newStatus } =
              classifyHealthChange(change);
            if (!degraded) return;
            logger.debug(
              `SLO: System ${systemId} degraded (${previousStatus} → ${newStatus})`,
            );
            await engine.handleSystemDown({
              systemId,
              getUpstreamHealthStatus,
            });
          },
          delivery: { mode: "work-queue", workerGroup: "slo-system-down", staleAfterSeconds: "never" },
        });

        // =====================================================================
        // Perspective 1: System goes UP — close downtime events
        // =====================================================================
        onEntityChanged({
          kind: HEALTH_ENTITY_KIND,
          handler: async (change) => {
            const { systemId, recovered } = classifyHealthChange(change);
            if (!recovered) return;
            logger.debug(`SLO: System ${systemId} recovered`);
            await engine.handleSystemUp({ systemId });

            // Also handle Perspective 2 (as upstream)
            const downstreamIds = await getDownstreamSystemIds(systemId);
            if (downstreamIds.length > 0) {
              await engine.handleUpstreamUp({
                upstreamSystemId: systemId,
                downstreamSystemIds: downstreamIds,
                getUpstreamHealthStatus,
              });
            }

            // Evaluate achievements on recovery (rapid_recovery, clean_sheet, etc.)
            await evaluateAchievements({
              systemId,
              service,
              engine,
              logger,
              emitHook,
            });
          },
          delivery: { mode: "work-queue", workerGroup: "slo-system-up", staleAfterSeconds: "never" },
        });

        // =====================================================================
        // Perspective 2: Upstream degraded — split downstream "self" events
        // We re-use the degraded transition, checking downstream systems
        // =====================================================================
        onEntityChanged({
          kind: HEALTH_ENTITY_KIND,
          handler: async (change) => {
            const { systemId, degraded } = classifyHealthChange(change);
            if (!degraded) return;
            const downstreamIds = await getDownstreamSystemIds(systemId);
            if (downstreamIds.length > 0) {
              await engine.handleUpstreamDown({
                upstreamSystemId: systemId,
                upstreamSystemName: systemId,
                downstreamSystemIds: downstreamIds,
              });
            }
          },
          delivery: { mode: "work-queue", workerGroup: "slo-upstream-down", staleAfterSeconds: "never" },
        });

        // =====================================================================
        // Subscribe to catalog system deletion (tombstone) for cleanup
        // =====================================================================
        onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            // Only react to a tombstone (delete), not create/update.
            if (change.next !== null) return;
            const systemId = change.id;
            logger.debug(
              `Cleaning up SLO data for deleted system: ${systemId}`,
            );
            await deleteObjectivesOfSystem({ service, emitHook, systemId });
            await service.deleteAchievementsForSystem({ systemId });
          },
          delivery: { mode: "work-queue", workerGroup: "slo-system-cleanup", staleAfterSeconds: "never" },
        });

        // =====================================================================
        // Incident lifecycle: open/close incident-forced downtime
        // =====================================================================
        // An active incident health override forces a system unhealthy/degraded
        // but does NOT change the checks-only `health` entity, so the health
        // handlers above never observe it. Subscribe to the incident lifecycle
        // hooks — which fire on create/update/resolve/delete INCLUDING
        // override-only edits (the reactive `incident` entity change would miss
        // those) — and reconcile each affected system's downtime against
        // effective health: open an incident-sourced event while forced down,
        // close it once resolved/deleted/cleared AND checks are healthy.
        // `work-queue` delivery = exactly-once per cluster, matching the health
        // handlers (a broadcast would double-apply the write).
        // One subscription per hook (a worker group is unique within a plugin).
        for (const [event, hook] of Object.entries(incidentHooks)) {
          await eventBus.subscribe({
            hook,
            listener: async ({ systemIds }) => {
              for (const systemId of systemIds) {
                await engine.reconcileIncidentDowntime({ systemId });
              }
            },
            options: {
              mode: "work-queue",
              workerGroup: `slo-incident-downtime-${event}`,
              staleAfterSeconds: "never",
            },
          });
        }

        // =====================================================================
        // Daily snapshot + streak calculation cron job
        // =====================================================================
        env.registerJob({
          ...dailySnapshotJob,
          run: async ({ logger: jobLogger }) => {
            await runDailySnapshotJob({
              service,
              engine,
              logger: jobLogger,
              getSloEntity: () => sloEntity,
              serialize: serializeSloEntity,
            });
          },
        });

        // The "SLO digest" notification target and its single resource, so a
        // user can follow the digest (also registered on the follow extension
        // point; this idempotent call keeps the resource upsert below from
        // racing that flush). Best-effort: a digest nobody can follow is far
        // less bad than an SLO plugin that will not boot.
        try {
          await notificationClient.registerNotificationTarget(
            targetToRegistration(sloDigestTarget),
          );
          await notificationClient.upsertNotificationResources({
            targetTypeId: sloDigestTarget.id,
            resources: [
              {
                resourceKey: SLO_DIGEST_RESOURCE.key,
                displayLabel: SLO_DIGEST_RESOURCE.label,
              },
            ],
          });
        } catch (error) {
          logger.warn(
            `Failed to register the SLO digest notification target: ${String(error)}`,
          );
        }

        // =====================================================================
        // Weekly digest cron job
        // =====================================================================
        env.registerJob({
          ...weeklyDigestJob,
          run: async ({ logger: jobLogger }) => {
            await runWeeklyDigest({
              service,
              engine,
              logger: jobLogger,
              emitHook,
              deliver: (digest) =>
                deliverSloDigest({
                  digest,
                  notificationClient,
                  resolveSystemNames: (systemIds) =>
                    resolveDigestSystemNames({ systemIds, catalogClient }),
                }),
            });
          },
        });

        logger.debug("✅ SLO Backend afterPluginsReady complete.");
      },
    });
  },
});

// Re-export hooks for other plugins to use

/** Display names of the systems a digest names; unknown ids are left out. */
async function resolveDigestSystemNames({
  systemIds,
  catalogClient,
}: {
  systemIds: string[];
  catalogClient: Pick<InferClient<typeof CatalogApi>, "getSystem">;
}): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  await Promise.all(
    systemIds.map(async (systemId) => {
      const system = await catalogClient.getSystem({ systemId }).catch(() => null);
      if (system?.name) names.set(systemId, system.name);
    }),
  );
  return names;
}
