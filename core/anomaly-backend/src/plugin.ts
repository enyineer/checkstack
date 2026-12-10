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
import { setupBaselineAnalyzerJob } from "./jobs/baseline-analyzer";
import { processCheckCompleted } from "./detector";
import * as schema from "./schema";
import { CatalogApi, SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import { AnomalyService } from "./service";
import { createRouter } from "./router";
import { createAnomalyRouterCache, type AnomalyRouterCache } from "./router-cache";
import {
  anomalyContract,
  anomalyCapabilities,
  anomalySystemSubscription,
  anomalyGroupSubscription,
  ANOMALY_STATE_CHANGED,
  pluginMetadata as anomalyPluginMetadata,
  anomalyAccess,
} from "@checkstack/anomaly-common";
import { specToRegistration } from "@checkstack/notification-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
import {
  registerAnomalyGitOpsKinds,
  registerAnomalyGitOpsDocumentation,
} from "./anomaly-gitops-kinds";

import { definePluginMetadata, flattenAccessRules } from "@checkstack/common";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { anomalyTourContribution } from "@checkstack/anomaly-common";

const pluginMetadata = definePluginMetadata({
  pluginId: "anomaly",
});

export const plugin = createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Welcome-tour chapters (shown in the UI and listed by the assistant).
    env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(anomalyTourContribution);
    env.registerAccessRules(flattenAccessRules(anomalyAccess));
    env.registerCapabilities(Object.values(anomalyCapabilities));
    // How to investigate and tune anomaly detection (discover -> read -> update).
    const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
    for (const section of buildAnomalyGuidance()) {
      aiGuidance.contribute(section, anomalyPluginMetadata);
    }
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
    env.registerSubscriptionSpecs([
      anomalySystemSubscription,
      anomalyGroupSubscription,
    ]);

    let routerCache: AnomalyRouterCache | undefined;

    // ─── GitOps Entity Kind Registration ─────────────────────────────
    // Mutable ref populated during init(); the reconciler closure pulls
    // the service via the lazy accessor at sync time.
    let gitopsService: AnomalyService | undefined;

    const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
    registerAnomalyGitOpsKinds({
      kindRegistry,
      getService: () => {
        if (!gitopsService)
          throw new Error("AnomalyService not initialized");
        return gitopsService;
      },
    });

    env.registerInit({
      schema,
      deps: {
        db: coreServices.database,
        logger: coreServices.logger,
        queueManager: coreServices.queueManager,
        cacheManager: coreServices.cacheManager,
        rpcClient: coreServices.rpcClient,
        rpc: coreServices.rpc,
        signalService: coreServices.signalService,
        collectorRegistry: coreServices.collectorRegistry,
      },
      init: async ({ db, logger, queueManager, cacheManager, rpc, signalService: rawSignalService, rpcClient, collectorRegistry }) => {
        logger.debug("Initializing Anomaly Detection Backend...");
        const signalService = notifyingSignals(rawSignalService);

        const cache = cacheManager.getProvider();
        const typedDb = db as SafeDatabase<typeof schema>;
        const healthCheckClient = rpcClient.forPlugin(HealthCheckApi);
        const catalogClient = rpcClient.forPlugin(CatalogApi);
        const notificationClient = rpcClient.forPlugin(NotificationApi);

        // Created before the analyzer job so the drift evaluator can drop the
        // cached anomaly lists on every row write, the same way the inline
        // spike detector does.
        const cacheForRouter = createAnomalyRouterCache({ cacheManager, logger });
        routerCache = cacheForRouter;

        await setupBaselineAnalyzerJob({
          db: typedDb,
          cache,
          logger,
          queueManager,
          healthCheckClient,
          signalService,
          catalogClient,
          notificationClient,
          collectorRegistry,
          routerCache: cacheForRouter,
        });

        const service = new AnomalyService(typedDb);
        gitopsService = service;

        // Contribute active anomalies to triage (Home + the AI
        // `system.issues` tool), read globally from shared Postgres. Triage
        // gates them on `anomaly_feed.read`.
        env.getExtensionPoint(triageIssuesExtensionPoint).contribute(
          createAnomalyTriageSource({ service, notifier: triageNotifier }),
          anomalyPluginMetadata,
        );

        // System hub: active (confirmed, unsuppressed) anomalies of one
        // system; environment-scoped when the hub asks for one environment.
        env.getExtensionPoint(systemHubExtensionPoint).contribute(
          createAnomalyHubContributor({
            listActiveAnomalies: ({ systemId, environmentId }) =>
              service.getAnomalies({
                systemId,
                state: "anomaly",
                ...(environmentId === null ? {} : { environmentId }),
                limit: 50,
              }),
          }),
          pluginMetadata,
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
      },
      afterPluginsReady: async ({ onHook, db, logger, cacheManager, rpcClient, collectorRegistry, signalService: rawSignalService }) => {
        const signalService = notifyingSignals(rawSignalService);
        const cache = cacheManager.getProvider();
        const typedDb = db as SafeDatabase<typeof schema>;
        const catalogClient = rpcClient.forPlugin(CatalogApi);
        const notificationClient = rpcClient.forPlugin(NotificationApi);

        // Register subscription specs against the platform. notification-
        // backend takes care of provisioning per-resource groups by joining
        // the spec's target type onto the resource registry catalog already
        // pushes — anomaly never needs to know about per-system or
        // per-group lifecycle.
        await Promise.all([
          notificationClient.registerSubscriptionSpec(
            specToRegistration(anomalySystemSubscription),
          ),
          notificationClient.registerSubscriptionSpec(
            specToRegistration(anomalyGroupSubscription),
          ),
        ]);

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
          });
        });
      },
    });
  },
});
