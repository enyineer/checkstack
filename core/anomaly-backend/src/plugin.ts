import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";
import { authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { legacyApi } from "./legacy-api";
import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import { OUTWARD_STALE_AFTER_SECONDS,
  createBackendPlugin,
  coreHooks,
  coreServices,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  createTriageChangeNotifier,
  triageIssueSourceExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
import { createAnomalyTriageSource } from "./triage-source";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
  defineSituationRelay,
  systemHubExtensionPoint,
  withSystemSituationRelay,
} from "@checkstack/catalog-backend-api";
import { createCheckDeletedListener } from "./check-deleted-listener";
import { removeSystemAnomalyData } from "./system-deleted-cleanup";
import { ANOMALY_HUB_SOURCE_ID, createAnomalyHubContributor } from "./system-hub";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";
import { registerAnomalyEmbedWidgets } from "./embed-widget";
import { buildAnomalyGuidance } from "./ai/guidance";
import {
  healthCheckHooks,
  healthcheckServices,
} from "@checkstack/healthcheck-backend-api";
import {
  followAssignmentChange,
  removeCheckAnomalies,
  settleOpenAnomalies,
} from "./open-anomalies";
import { createBaselineAnalyzerJob } from "./jobs/baseline-analyzer";
import { processCheckCompleted } from "./detector";
import { automationOutcomeExtensionPoint, automationTriggerExtensionPoint, entityExtensionPoint, type EntityHandle } from "@checkstack/automation-backend-api";
import {
  anomalyEntity as anomalyEntityType,
  createAnomalyEntityRead,
  createAnomalyEntityWriter,
  type AnomalyEntityState,
} from "./anomaly-entity";
import { registerAnomalyOutcomes } from "./automation-outcomes";
import { anomalyTriggers } from "./anomaly-triggers";
import * as schema from "./schema";
import { CatalogApi, SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import { AnomalyService } from "./service";
import { buildAnomalyProblemDispatch, reportAnomalySuppressionChange } from "./problems";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import { createRouter } from "./router";
import { createAnomalyRouterCache} from "./router-cache";
import { createAnomalyConfigWriter } from "./config-writes";
import {
  anomalyContract,
  anomalyCapabilities,
  anomalyAlertType,
  ANOMALY_STATE_CHANGED,
  metricAnomalyProblem,
  pluginMetadata,
} from "@checkstack/anomaly-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";
import {
  registerAnomalyGitOpsKinds,
  registerAnomalyGitOpsDocumentation,
} from "./anomaly-gitops-kinds";

import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { anomalyTourContribution } from "@checkstack/anomaly-common";

export const plugin = createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerCapabilities(Object.values(anomalyCapabilities));

    // ─── Problems: "Metric anomaly" ──────────────────────────────────────
    // The detectors report confirmed / recovered edges; the problems platform
    // owns the lifecycle (recovery time, flapping) and calls `notify` from its
    // outbox for the messages that are due. Per-user anomaly mutes still apply.
    // The kind is registered in init below.

    // Every ANOMALY_STATE_CHANGED broadcast (the inline spike detector and the
    // drift evaluator) also tells triage its anomaly issues may have changed.
    const triageNotifier = createTriageChangeNotifier();
    // The same broadcast also re-announces the system hub situation of the
    // anomaly's system, so an open system page refreshes its failing list.
    const notifyingSignals = (
      signalService: Parameters<typeof withTriageNotify>[0]["signalService"],
    ) =>
      withSystemSituationRelay({
        signalService: withTriageNotify({
          signalService,
          signals: [ANOMALY_STATE_CHANGED],
          notifier: triageNotifier,
        }),
        relays: [
          defineSituationRelay({
            signal: ANOMALY_STATE_CHANGED,
            sourceId: ANOMALY_HUB_SOURCE_ID,
            systemIds: (payload) => [payload.systemId],
          }),
        ],
      });
    env.registerInit({
      clients: { catalog: CatalogApi, healthCheck: HealthCheckApi, notification: NotificationApi },
      schema,
      deps: {
        db: coreServices.database,
        logger: coreServices.logger,
        cacheManager: coreServices.cacheManager,
        rpc: coreServices.rpc,
        signalService: coreServices.signalService,
        collectorRegistry: healthcheckServices.collectorRegistry,
      },
      init: async ({ clients: { healthCheck: healthCheckClient, catalog: catalogClient, notification: notificationClient }, db, logger, cacheManager, rpc, signalService: rawSignalService, collectorRegistry }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(anomalyTourContribution);
        // Embed widgets (active anomalies for hosts), buffered behind the point.
        registerAnomalyEmbedWidgets(env.getExtensionPoint(widgetExtensionPoint));
        // How to investigate and tune anomaly detection (discover -> read -> update).
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildAnomalyGuidance()) {
          aiGuidance.register(section);
        }

        // Declare the anomaly alert type people can follow (the platform
        // persists it once every plugin is ready).
        env
          .getExtensionPoint(notificationFollowExtensionPoint)
          .registerAlertType(anomalyAlertType);

        logger.debug("Initializing Anomaly Detection Backend...");
        const signalService = notifyingSignals(rawSignalService);

        const cache = cacheManager.getProvider();
        const typedDb = db as SafeDatabase<typeof schema>;
        // Problems are contributed from init (register() only declares).
        const anomalyProblems = env
          .getExtensionPoint(problemKindExtensionPoint)
          .register({ kind: metricAnomalyProblem,
            notify: async (context) => {
              // Read when the message is due, so a change made since the anomaly
              // opened counts. A failed read throws and the outbox retries.
              const { systemId, fieldPath } = context.problem.key;
              const service = new AnomalyService(typedDb);
              const delivery = await service.resolveDelivery({
                problem: context.problem.key,
                collectorRegistry,
              });
              if (!delivery.notify) return;
              const mutedUserIds = await service.getMutedUserIds({ systemId, fieldPath });
              await notificationClient.notifyFollowers(
                buildAnomalyProblemDispatch({
                  context,
                  mutedUserIds: [...mutedUserIds],
                  watched: delivery.watched,
                }),
              );
            },
          });

        // Created before the analyzer job so the drift evaluator can drop the
        // cached anomaly lists on every row write, the same way the inline
        // spike detector does.
        const cacheForRouter = createAnomalyRouterCache({ cacheManager, logger });

        // ─── Reactive `anomaly` entity ─────────────────────────────────────
        // PLUGIN-BACKED (Model B): the `anomalies` table IS the current state;
        // `read` resolves rows by id from shared Postgres. The detector, the
        // drift evaluator and suppression route every write that changes the
        // reactive subset through `entityWriter` (handle.mutate / remove).
        for (const trigger of anomalyTriggers) {
          env.getExtensionPoint(automationTriggerExtensionPoint).register(trigger);
        }
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const anomalyEntity: EntityHandle<AnomalyEntityState> =
          entityPoint.defineEntity({
            ...anomalyEntityType,
            read: createAnomalyEntityRead({ db: typedDb }),
          });
        entityPoint.declareNonReactiveState({
          table: "anomaly_baselines",
          reason: "bookkeeping",
          note: "Rolling per-field statistics the detectors compare runs against. The anomaly rows themselves are reactive.",
        });
        const entityWriter = createAnomalyEntityWriter({
          getHandle: () => anomalyEntity,
          db: typedDb,
          logger,
        });

        env.registerJob(
          createBaselineAnalyzerJob({
            db: typedDb,
            cache,
            logger,
            healthCheckClient,
            signalService,
            catalogClient,
            problems: anomalyProblems,
            collectorRegistry,
            routerCache: cacheForRouter,
            entityWriter,
          }),
        );

        const service = new AnomalyService(typedDb, entityWriter);
        // The ONE write path for detection settings, shared by the RPC router
        // and the GitOps anomaly extensions so their side effects (cache
        // invalidation, declared effects) cannot diverge.
        const configWriter = createAnomalyConfigWriter({
          service,
          cache: cacheForRouter,
          logger,
          signalService,
          settleOpenAnomalies: ({ configurationId, systemId }) =>
            settleOpenAnomalies({
              configurationId,
              systemId,
              db: typedDb,
              entityWriter,
              routerCache: cacheForRouter,
              signalService,
              problems: anomalyProblems,
              catalogClient,
              logger,
              collectorRegistry,
              loadSettings: () => service.loadAnomalySettings({ configurationId, systemId }),
            }),
        });

        // Outcome trigger / condition over the `anomaly` entity ("Anomaly
        // detected", "System has an active anomaly").
        registerAnomalyOutcomes({
          outcomes: env.getExtensionPoint(automationOutcomeExtensionPoint),
          deps: {
            listActiveAnomalyIdsForSystems: (input) =>
              service.listActiveAnomalyIdsForSystems(input),
            latestAnomalyIdForSystem: (input) =>
              service.latestAnomalyIdForSystem(input),
          },
        });

        // ─── GitOps Entity Kind Registration ─────────────────────────────
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        registerAnomalyGitOpsKinds({
          kindRegistry,
          getConfigWriter: () => configWriter,
        });

        // Contribute active anomalies to triage (Home + the AI
        // `system.issues` tool), read globally from shared Postgres. Triage
        // gates them on `anomaly_feed.read`.
        env.getExtensionPoint(triageIssueSourceExtensionPoint).register(
          createAnomalyTriageSource({
            service,
            problems: anomalyProblems,
            notifier: triageNotifier,
          }),
        );

        // System hub: active (confirmed, unsuppressed) anomalies of one
        // system; environment-scoped when the hub asks for one environment.
        env.getExtensionPoint(systemHubExtensionPoint).register(
          createAnomalyHubContributor({
            listActiveAnomalies: ({ systemId, environmentId }) =>
              service.getAnomalies({
                systemId,
                state: "anomaly",
                ...(environmentId === null ? {} : { environmentId }),
                limit: 50,
              }),
          }),
        );

        const router = createRouter(service, logger, cacheForRouter, {
          configWriter,
          // Suppressing / un-suppressing changes which anomalies are active
          // without a state transition, so announce it explicitly.
          onSuppressionChanged: async ({ systemId, anomalyId, suppressed }) => {
            const row = await service.getAnomalyRow({ anomalyId });
            if (row) {
              await reportAnomalySuppressionChange({
                row,
                suppressed,
                problems: anomalyProblems,
                catalogClient,
                logger,
              });
            }
            triageNotifier.notify({ systemIds: [systemId] });
            await signalService.broadcast({
              signal: SYSTEM_SITUATION_CHANGED,
              payload: {
                systemId,
                sourceId: ANOMALY_HUB_SOURCE_ID,
              },
            });
          },
        });
        env.getExtensionPoint(upgradeNoticeExtensionPoint).register({
          id: "alerts-need-view-anomalies",
          since: "1.0.0",
          kind: "changed",
          label: "Anomaly alerts reach only people who may view anomalies",
          body:
            "Following a system is not enough anymore. The Viewer role includes View anomalies; add it to a custom role whose members should keep getting anomaly alerts.",
          link: {
            label: "Roles",
            href: resolveRoute(authRoutes.routes.accessSection, { section: "roles" }),
          },
        });
        rpc.registerRouter({ router, contract: anomalyContract, legacyApi });

        logger.debug("Anomaly Detection Backend initialized.");
        return { routerCache: cacheForRouter, entityWriter, anomalyProblems };
      },
      afterPluginsReady: async ({ clients: { catalog: catalogClient, healthCheck: healthCheckClient }, onHook, emitHook, db, logger, cacheManager, collectorRegistry, signalService: rawSignalService, initResult }) => {
        const { routerCache, entityWriter, anomalyProblems } = initResult;
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);

        const signalService = notifyingSignals(rawSignalService);
        const cache = cacheManager.getProvider();
        const typedDb = db as SafeDatabase<typeof schema>;

        // GitOps spec-schema docs need the collector registry to be
        // populated so we can enumerate per-collector result fields and
        // register conditional variants under `anomaly.fieldOverrides`.
        registerAnomalyGitOpsDocumentation({
          kindRegistry,
          collectorRegistry,
        });

        // A deleted catalog system takes its anomalies, baselines, overrides
        // and mutes with it (no FK into the catalog schema, so nothing
        // cascades). The `catalog-system` tombstone, once per cluster.
        entityPoint.onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstone only
            logger.debug(`Removing anomaly data of deleted system: ${change.id}`);
            await removeSystemAnomalyData({
              db: typedDb,
              entityWriter,
              cache: routerCache,
              systemId: change.id,
            });
          },
          delivery: { mode: "work-queue", workerGroup: "anomaly-system-cleanup", staleAfterSeconds: "never" },
        });

        const lifecycle = {
          db: typedDb,
          entityWriter,
          routerCache,
          signalService,
          problems: anomalyProblems,
          catalogClient,
          logger,
        };

        // An unassigned or switched off check, or one that left an environment,
        // takes its open anomalies with it. Never stale: it follows the current
        // assignment, whatever the event was about.
        onHook({
          hook: healthCheckHooks.assignmentChanged,
          listener: async ({ systemId, configurationId }) => {
            await followAssignmentChange({
              ...lifecycle,
              systemId,
              configurationId,
              loadAssignments: () => healthCheckClient.getSystemAssociations({ systemId }),
            });
          },
          options: {
            mode: "work-queue",
            workerGroup: "anomaly-assignment-cleanup",
            staleAfterSeconds: "never",
          },
        });

        // A deleted check takes its anomalies, baselines and settings with it.
        onHook({
          hook: coreHooks.resourceDeleted,
          listener: createCheckDeletedListener({
            removeAnomalies: ({ configurationId }) =>
              removeCheckAnomalies({ ...lifecycle, configurationId }),
            removeCheckData: (args) => new AnomalyService(typedDb).removeCheckData(args),
            invalidateBaselines: () => routerCache.invalidateBaselines(),
          }),
          options: {
            mode: "work-queue",
            workerGroup: "anomaly-check-cleanup",
            staleAfterSeconds: "never",
          },
        });

        // `anomaly.anomaly.detected|cleared` are recorded by the entity writer
        // INSIDE the transaction of the table write that causes them (one
        // emission per transition, atomic with the write), so there is no
        // entity-change listener for them. Bind the emitter now that it exists.
        entityWriter.bindEmitHook(emitHook);

        onHook({
          hook: healthCheckHooks.checkCompleted,
          listener: async (payload) => {
            await processCheckCompleted({
              ...payload,
              db: typedDb,
              cache,
              routerCache,
              logger,
              catalogClient,
              problems: anomalyProblems,
              signalService,
              collectorRegistry,
              entityWriter,
            });
          },
          // Once per cluster: every result moves the confirmation counters. Not
          // retried, because a second pass over the fields before the failure
          // would count them twice; the next run is the retry.
          options: {
            mode: "work-queue",
            workerGroup: "anomaly-check-completed",
            // An old result says nothing about now, and an anomaly notifies.
            staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
            maxRetries: 0,
          },
        });
      },
    });
  },
});
