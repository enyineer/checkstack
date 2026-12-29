import { notificationFollowExtensionPoint, notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import {
  dashboardBlockExtensionPoint,
} from "@checkstack/dashboards-backend-api";
import { sloObjectivesSnapshotReader } from "./dashboard-snapshot-readers";
import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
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
  sloObjectivesDataSourceSpec,
  SLO_STATUS_CHANGED,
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
  entityExtensionPoint,
  type EntityHandle,
} from "@checkstack/automation-backend-api";
import { sloAchievementTrigger } from "./achievement-trigger";
import { sloWeeklyDigestTrigger } from "./weekly-digest-trigger";
import { sloAutomationTemplates } from "./automation-templates";
import { SloService } from "./service";
import { SloEngine } from "./slo-engine";
import { createRouter } from "./router";
import { createSloCache } from "./cache";
import { createIncidentDowntimeListener } from "./incident-downtime";
import { setLinksChangedHook } from "./links-changed";
import { setObjectiveDeletedHook } from "./objective-deleted";
import { buildSloBreachProblemDispatch, sloBreachProblemReport } from "./problems";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import { DependencyApi } from "@checkstack/dependency-common";
import { HealthCheckApi, SystemHealthStatusSchema } from "@checkstack/healthcheck-common";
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
  healthCheckHooks,
} from "@checkstack/healthcheck-backend-api";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  sloEntity as sloEntityType,
  createSloBudgetWriter,
  createSloEntityRead,
  reconcileSloObjectives,
  sloEntityLockKey,
  type PublishedSloBudget,
  type SloEntitySerializer,
  type SloEntityState,
} from "./slo-entity";
import { wireSloHealthSource } from "./health-source";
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
  healthCheckExistsFromApi,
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

// `incidentHooks` (incident-common: created/updated/resolved/deleted) fire on
// EVERY incident write, incl. override changes. Consumed with `work-queue`
// delivery so the downtime reconcile runs exactly once per cluster (like the
// health handlers). The reconcile is idempotent, so a missed delivery
// self-heals on the next event.

/**
 * How often a health change is tried again when a read it needs fails. An
 * outage of the platform's own services must not lose a downtime.
 */
const HEALTH_CHANGE_MAX_RETRIES = 8;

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

        automationTriggers.register(sloAchievementTrigger);
        automationTriggers.register(sloWeeklyDigestTrigger);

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
          logger,
          service,
          engine,
          cache,
          signalService,
          listAssignedCheckIds: assignedChecksFromHealthCheckApi({ rpcClient }),
        });
        registerSloGitOpsKinds({
          kindRegistry,
          getWrites: () => objectiveWrites,
          healthCheckExists: healthCheckExistsFromApi({ rpcClient }),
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
         * recovery path agree. Throws when the RPC is unavailable: a page
         * then shows the numbers without the exclusion, and nothing is stored
         * or announced (see `computeStatus`).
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
        };
        sharedEngine.setMaintenanceWindowsResolver(maintenanceWindowsResolver);
        engine.setMaintenanceWindowsResolver(maintenanceWindowsResolver);

        // Which check an SLO measures, by name, on every surface that shows it.
        const checkNames = checkNamesFromHealthCheckApi({ healthCheckClient, cache, logger });
        sharedEngine.setCheckNamesResolver(checkNames);
        engine.setCheckNamesResolver(checkNames);

        // Live health (with the overrides of active incidents), dependencies
        // and recovery times, on both engines so that every path agrees.
        for (const target of [sharedEngine, engine]) {
          wireSloHealthSource({ engine: target, healthCheckClient, dependencyClient });
        }

        /**
         * Incident-override LABELING resolver: reports whether an incident
         * currently forces a health override onto a system
         * (`IncidentApi.getActiveHealthOverrides`). Used ONLY to label a new
         * downtime event's `source` (the open/close DECISIONS use effective
         * health above). Fails open to "not active" — a labeling default, never a
         * close decision. Set on both engines (the objective writes and
         * the event-driven incident channel).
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

        // The `slo` entity reports the PUBLISHED budget. Every downtime write
        // (open / close / split), the reconcile job below
        // and the daily snapshot re-evaluate the live budget and publish it
        // through `handle.mutate`, so "Error budget drops below X%" sees the
        // crossing. The live budget is computed outside the lock (it issues
        // RPCs); only the publish (prev snapshot, write, diff, emit) is
        // serialized per objective, so two evaluations emit one transition.
        const serializeSloEntity: SloEntitySerializer = ({ objectiveId, fn }) =>
          advisoryLock.withXactLock({ key: sloEntityLockKey(objectiveId), fn });
        /** Report whether the SLO is missed; the problems platform decides what is sent. */
        const reportBreach = async ({
          objectiveId,
          budgetRemainingPercent,
          availability,
          evaluatedAt,
        }: PublishedSloBudget) => {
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
        };
        const budgetWriter = createSloBudgetWriter({
          getHandle: () => sloEntity,
          service,
          computeLiveBudget: async ({ objectiveId }) => {
            const objective = await service.getObjective({ id: objectiveId });
            if (!objective) return;
            const status = await sharedEngine.computeStatus({
              objective,
              requireComplete: true,
            });
            return {
              budgetRemainingPercent: status.errorBudgetRemainingPercent,
              availability: status.currentAvailability,
            };
          },
          serialize: serializeSloEntity,
          onPublished: reportBreach,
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
            await reconcileSloObjectives({
              service,
              engine,
              publish: budgetWriter.publish,
              onError: ({ objectiveId, error }) =>
                jobLogger.warn(`SLO ${objectiveId}: periodic reconcile failed`, { error }),
            });
          },
        });

        // Side-effecting writes that must run once per cluster, so every
        // consumer below uses `work-queue` delivery. A handler throws when
        // something could not be read, and the queue runs it again: every write
        // is idempotent.

        // =====================================================================
        // Perspective 1: the health of a system changed - its own downtime
        // =====================================================================
        onEntityChanged({
          kind: HEALTH_ENTITY_KIND,
          handler: async (change) => {
            const { systemId, newStatus, recovered } = classifyHealthChange(change);
            await engine.handleHealthChange({
              systemId,
              status: SystemHealthStatusSchema.safeParse(newStatus).data,
              at: new Date(change.occurredAt),
            });
            if (!recovered) return;
            // Evaluate achievements on recovery (rapid_recovery, clean_sheet, etc.)
            await evaluateAchievements({
              systemId,
              service,
              engine,
              logger,
              emitHook,
            });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "slo-system-health",
            staleAfterSeconds: "never",
            maxRetries: HEALTH_CHANGE_MAX_RETRIES,
          },
        });

        // =====================================================================
        // Perspective 2: the health of a system others depend on changed -
        // who caused their downtime
        // =====================================================================
        onEntityChanged({
          kind: HEALTH_ENTITY_KIND,
          handler: async (change) => {
            const { systemId } = classifyHealthChange(change);
            const { dependencies } = await dependencyClient.listSystemDependencies({
              systemId,
              direction: "downstream",
            });
            await engine.handleUpstreamChange({
              upstreamSystemId: systemId,
              downstreamSystemIds: dependencies.map((d) => d.sourceSystemId),
              at: new Date(change.occurredAt),
            });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "slo-upstream-health",
            staleAfterSeconds: "never",
            maxRetries: HEALTH_CHANGE_MAX_RETRIES,
          },
        });

        // =====================================================================
        // One run of a check finished: SLOs that measure only that check. The
        // check can fail or recover while the health of its system stays the same.
        // =====================================================================
        await eventBus.subscribe({
          hook: healthCheckHooks.checkCompleted,
          listener: ({ systemId, configurationId, status, timestamp }) =>
            engine.handleCheckRun({
              systemId,
              configurationId,
              runStatus: status,
              at: new Date(timestamp),
            }),
          options: {
            mode: "work-queue",
            workerGroup: "slo-check-completed",
            staleAfterSeconds: "never",
          },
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
            listener: createIncidentDowntimeListener({ engine }),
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
              onPublished: reportBreach,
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
