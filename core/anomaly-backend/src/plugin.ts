import { notificationSubscriptionExtensionPoint } from "@checkstack/notification-backend";
import { createBackendPlugin, coreServices, type SafeDatabase } from "@checkstack/backend-api";
import {
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend";
import { createAnomalyTriageSource } from "./triage-source";
import {
  situationRelay,
  systemHubExtensionPoint,
  withSystemSituationRelay,
} from "@checkstack/catalog-backend";
import { ANOMALY_HUB_SOURCE_ID, createAnomalyHubContributor } from "./system-hub";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { buildAnomalyGuidance } from "./ai/guidance";
import { healthCheckHooks } from "@checkstack/healthcheck-backend";
import { createBaselineAnalyzerJob } from "./jobs/baseline-analyzer";
import { processCheckCompleted } from "./detector";
import {
  automationOutcomeExtensionPoint,
  entityExtensionPoint,
  type EntityHandle,
} from "@checkstack/automation-backend";
import {
  ANOMALY_ENTITY_KIND,
  AnomalyEntityStateSchema,
  createAnomalyEntityRead,
  createAnomalyEntityWriter,
  type AnomalyEntityState,
} from "./anomaly-entity";
import { registerAnomalyOutcomes } from "./automation-outcomes";
import * as schema from "./schema";
import { CatalogApi, SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import { AnomalyService } from "./service";
import { createRouter } from "./router";
import { createAnomalyRouterCache} from "./router-cache";
import {
  anomalyContract,
  anomalyCapabilities,
  anomalySystemSubscription,
  anomalyGroupSubscription,
  ANOMALY_STATE_CHANGED,
  pluginMetadata,
} from "@checkstack/anomaly-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
import {
  registerAnomalyGitOpsKinds,
  registerAnomalyGitOpsDocumentation,
} from "./anomaly-gitops-kinds";

import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { anomalyTourContribution } from "@checkstack/anomaly-common";

export const plugin = createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerCapabilities(Object.values(anomalyCapabilities));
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
          situationRelay({
            signal: ANOMALY_STATE_CHANGED,
            sourceId: ANOMALY_HUB_SOURCE_ID,
            systemIds: (payload) => [payload.systemId],
          }),
        ],
      });
    // Declared subscription specs feed the plugin loader's
    // dependency sorter — each spec's target.ownerPlugin becomes an
    // implicit init-order dep, so anomaly waits for catalog (the
    // owner of catalogSystemTarget / catalogGroupTarget) before its
    // own init + afterPluginsReady runs.

    env.registerInit({
      clients: { catalog: CatalogApi, healthCheck: HealthCheckApi, notification: NotificationApi },
      schema,
      deps: {
        db: coreServices.database,
        logger: coreServices.logger,
        cacheManager: coreServices.cacheManager,
        rpc: coreServices.rpc,
        signalService: coreServices.signalService,
        collectorRegistry: coreServices.collectorRegistry,
      },
      init: async ({ clients: { healthCheck: healthCheckClient, catalog: catalogClient, notification: notificationClient }, db, logger, cacheManager, rpc, signalService: rawSignalService, collectorRegistry }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(anomalyTourContribution);
        // How to investigate and tune anomaly detection (discover -> read -> update).
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildAnomalyGuidance()) {
          aiGuidance.register(section);
        }

        // Declare the notification subscription specs this plugin owns (the
        // platform persists them once every target is registered).
        const subscriptionSpecs = env.getExtensionPoint(
          notificationSubscriptionExtensionPoint,
        );
        subscriptionSpecs.register(anomalySystemSubscription);
        subscriptionSpecs.register(anomalyGroupSubscription);

        logger.debug("Initializing Anomaly Detection Backend...");
        const signalService = notifyingSignals(rawSignalService);

        const cache = cacheManager.getProvider();
        const typedDb = db as SafeDatabase<typeof schema>;

        // Created before the analyzer job so the drift evaluator can drop the
        // cached anomaly lists on every row write, the same way the inline
        // spike detector does.
        const cacheForRouter = createAnomalyRouterCache({ cacheManager, logger });

        // ─── Reactive `anomaly` entity ─────────────────────────────────────
        // PLUGIN-BACKED (Model B): the `anomalies` table IS the current state;
        // `read` resolves rows by id from shared Postgres. The detector, the
        // drift evaluator and suppression route every write that changes the
        // reactive subset through `entityWriter` (handle.mutate / remove).
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const anomalyEntity: EntityHandle<AnomalyEntityState> =
          entityPoint.defineEntity<AnomalyEntityState>({
            kind: ANOMALY_ENTITY_KIND,
            state: AnomalyEntityStateSchema,
            read: createAnomalyEntityRead({ db: typedDb }),
          });
        entityPoint.declareNonReactiveState({
          table: "anomaly_baselines",
          reason: "bookkeeping",
          note: "Rolling per-field statistics the detectors compare runs against. The anomaly rows are the `anomaly` entity.",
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
            notificationClient,
            collectorRegistry,
            routerCache: cacheForRouter,
            entityWriter,
          }),
        );

        const service = new AnomalyService(typedDb, entityWriter);

        // Outcome trigger / condition over the `anomaly` entity ("Anomaly
        // detected", "System has an active anomaly").
        registerAnomalyOutcomes({
          outcomes: env.getExtensionPoint(automationOutcomeExtensionPoint),
          deps: {
            listActiveAnomalyIdsForSystems: (input) =>
              service.listActiveAnomalyIdsForSystems(input),
          },
        });

        // ─── GitOps Entity Kind Registration ─────────────────────────────
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        registerAnomalyGitOpsKinds({
          kindRegistry,
          getService: () => service,
        });

        // Contribute active anomalies to triage (Home + the AI
        // `system.issues` tool), read globally from shared Postgres. Triage
        // gates them on `anomaly_feed.read`.
        env.getExtensionPoint(triageIssuesExtensionPoint).register(
          createAnomalyTriageSource({ service, notifier: triageNotifier }),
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
          // Suppressing / un-suppressing changes which anomalies are active
          // without a state transition, so announce it explicitly.
          onSuppressionChanged: async ({ systemId }) => {
            triageNotifier.notify({ systemIds: [systemId] });
            await signalService.broadcast(SYSTEM_SITUATION_CHANGED, {
              systemId,
              sourceId: ANOMALY_HUB_SOURCE_ID,
            });
          },
        });
        rpc.registerRouter(router, anomalyContract);

        logger.debug("Anomaly Detection Backend initialized.");
        return { routerCache: cacheForRouter, entityWriter };
      },
      afterPluginsReady: async ({ clients: { catalog: catalogClient, notification: notificationClient }, onHook, db, logger, cacheManager, collectorRegistry, signalService: rawSignalService, initResult }) => {
        const { routerCache, entityWriter } = initResult;
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);

        const signalService = notifyingSignals(rawSignalService);
        const cache = cacheManager.getProvider();
        const typedDb = db as SafeDatabase<typeof schema>;

        // Register subscription specs against the platform. notification-
        // backend takes care of provisioning per-resource groups by joining
        // the spec's target type onto the resource registry catalog already
        // pushes — anomaly never needs to know about per-system or
        // per-group lifecycle.

        // GitOps spec-schema docs need the collector registry to be
        // populated so we can enumerate per-collector result fields and
        // register conditional variants under `anomaly.fieldOverrides`.
        registerAnomalyGitOpsDocumentation({
          kindRegistry,
          collectorRegistry,
        });

        onHook(healthCheckHooks.checkCompleted, async (payload) => {
          await processCheckCompleted({
            ...payload,
            db: typedDb,
            cache,
            routerCache,
            logger,
            catalogClient,
            notificationClient,
            signalService,
            collectorRegistry,
            entityWriter,
          });
        });
      },
    });
  },
});
