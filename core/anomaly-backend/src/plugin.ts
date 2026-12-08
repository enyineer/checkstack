import { createBackendPlugin, coreServices, type SafeDatabase } from "@checkstack/backend-api";
import {
  systemSignalsExtensionPoint,
  createSystemAccessResolver,
} from "@checkstack/ai-backend";
import { createAnomalySignalsContributor } from "./system-signals";
import { systemHubExtensionPoint } from "@checkstack/catalog-backend";
import { createAnomalyHubContributor } from "./system-hub";
import { healthCheckHooks } from "@checkstack/healthcheck-backend";
import { setupBaselineAnalyzerJob } from "./jobs/baseline-analyzer";
import { processCheckCompleted } from "./detector";
import * as schema from "./schema";
import { CatalogApi } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import { AnomalyService } from "./service";
import { createRouter } from "./router";
import { createAnomalyRouterCache, type AnomalyRouterCache } from "./router-cache";
import {
  anomalyContract,
  anomalyAccessRules,
  anomalySystemSubscription,
  anomalyGroupSubscription,
} from "@checkstack/anomaly-common";
import { specToRegistration } from "@checkstack/notification-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
import {
  registerAnomalyGitOpsKinds,
  registerAnomalyGitOpsDocumentation,
} from "./anomaly-gitops-kinds";

import { definePluginMetadata } from "@checkstack/common";

const pluginMetadata = definePluginMetadata({
  pluginId: "anomaly",
});

export const plugin = createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerAccessRules(anomalyAccessRules);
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
      init: async ({ db, logger, queueManager, cacheManager, rpc, rpcClient, signalService, collectorRegistry }) => {
        logger.debug("Initializing Anomaly Detection Backend...");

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

        // Contribute anomaly problem state to the dashboard `system.issues`
        // aggregator. The contributor gates the originating principal on
        // anomaly's own read rule and reads globally from shared Postgres - see
        // createAnomalySignalsContributor.
        env
          .getExtensionPoint(systemSignalsExtensionPoint)
          .contribute(
            createAnomalySignalsContributor({
              service,
              resolver: createSystemAccessResolver(rpcClient),
            }),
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

        const router = createRouter(service, logger, cacheForRouter);
        rpc.registerRouter(router, anomalyContract);

        logger.debug("Anomaly Detection Backend initialized.");
      },
      afterPluginsReady: async ({ onHook, db, logger, cacheManager, rpcClient, collectorRegistry, signalService }) => {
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
