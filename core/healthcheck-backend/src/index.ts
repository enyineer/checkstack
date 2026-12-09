import { setLinksChangedHook } from "./links-changed";
import {
  dashboardBuildingBlocksExtensionPoint,
  dashboardSnapshotExtensionPoint,
} from "@checkstack/dashboards-backend";
import {
  healthMetricsSnapshotReader,
  healthStatusSnapshotReader,
} from "./dashboard-snapshot-readers";
import {
  setupHealthCheckWorker,
  recomputeSystemRollupHealth,
  persistRunAndReact,
  type HealthRunReaction,
} from "./queue-executor";
import { healthCheckHooks } from "./hooks";
import { reconcileHealthCheckJobs } from "./schedule-reconciler";
import { SatelliteApi } from "@checkstack/satellite-common";
import { setupRetentionJob } from "./retention-job";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend";
import { count as usageCount } from "drizzle-orm";
import * as schema from "./schema";
import {
  healthCheckAccessRules,
  healthcheckCapabilities,
  healthCheckAccess,
  healthCheckResourceTypes,
  pluginMetadata,
  healthCheckContract,
  healthcheckRoutes,
  healthcheckSystemSubscription,
  healthcheckGroupSubscription,
  healthMetricsDataSourceSpec,
  healthStatusDataSourceSpec,
  SYSTEM_STATUS_CHANGED,
  HEALTHCHECK_CONFIG_CHANGED,
} from "@checkstack/healthcheck-common";
import {
  NotificationApi,
  specToRegistration,
} from "@checkstack/notification-common";
import {
  aiToolExtensionPoint,
  aiGuidanceExtensionPoint,
} from "@checkstack/ai-backend";
import {
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  triageTimelineExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend";
import { createHeartbeatTimelineProvider } from "./triage/timeline";
import {
  buildHealthcheckAiTools,
  buildHealthcheckGuidance,
} from "./ai/register-ai-tools";
import { createHealthcheckTriageSource } from "./triage/issue-source";
import { createFailingSinceReader } from "./triage/failing-since";
import { statusWidgetTypeExtensionPoint } from "@checkstack/status-page-backend";
import { registerHealthcheckStatusWidgets } from "./status-page/widgets";
import {
  createBackendPlugin,
  coreServices,
  type EmitHookFn,
  type SafeDatabase,
  type HealthCheckRegistry,
  type CollectorRegistry,
  type AdvisoryLockService,
} from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import {
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
  automationHealthStateExtensionPoint,
  type AutomationHealthStateProvider,
  automationTriggerExtensionPoint,
  entityExtensionPoint,
  type EntityHandle,
} from "@checkstack/automation-backend";
import {
  HEALTH_ENTITY_KIND,
  HealthEntityStateSchema,
  createHealthEntityRead,
  deriveHealthTriggerEvents,
  healthChangeToPayload,
  type HealthEntityState,
} from "./health-entity";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
import {
  secretResolverRef,
  internalSecretsRef,
  secretReferenceExtensionPoint,
} from "@checkstack/secrets-backend";
import { createHealthCheckSecretReferenceContributor } from "./secret-usage-contributor";
import type { HealthCheckSecretsDeps } from "./config-secrets";
import { backfillConfigSecrets } from "./config-secrets-backfill";
import { createHealthCheckRouter } from "./router";
import { HealthCheckService } from "./service";
import {
  assignmentArtifactType,
  createHealthCheckActions,
  healthCheckTriggers,
} from "./automations";
import { registerHealthcheckGitOpsKinds, registerHealthcheckGitOpsDocumentation } from "./healthcheck-gitops-kinds";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
  systemHubExtensionPoint,
} from "@checkstack/catalog-backend";
import { createHealthcheckHubContributor } from "./system-hub/contributor";
import {
  satelliteHooks,
  satelliteCheckBridgeExtensionPoint,
  type SatelliteCheckBridge,
} from "@checkstack/satellite-backend";
import { createSatelliteCheckBridge } from "./satellite-bridge";
import { createAutomationHealthStateProvider } from "./automation-health-state";
import { CatalogApi } from "@checkstack/catalog-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import { IncidentApi } from "@checkstack/incident-common";
import { GitOpsApi } from "@checkstack/gitops-common";
import { registerSearchProvider } from "@checkstack/command-backend";
import { resolveRoute } from "@checkstack/common";
import type { InferClient } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import { setupRollupConsumer } from "./rollup-consumer";
import { createHealthCheckCache } from "./cache";
import { createHeartbeatReader } from "./heartbeat";
import { createCachedScope } from "@checkstack/cache-utils";
import { inArray, ilike } from "drizzle-orm";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { healthcheckTourContribution } from "@checkstack/healthcheck-common";

// Store emitHook reference for use during Phase 2 init
let storedEmitHook: EmitHookFn | undefined;

// The reactive `health` entity handle (§10.3). Defined in register() via
// the entity extension point (buffered until automation-backend registers
// the impl); mutations only fire from init() onward once the read accessor
// has its db + service.
let healthEntity: EntityHandle<HealthEntityState> | undefined;

// PLUGIN-BACKED + COMPUTED kind: the `health` aggregate has no domain table and
// no framework `entity_state` row — its current state is COMPUTED on read from
// the durable `health_check_runs` (via `getSystemHealthStatus`). The db +
// service are only available in init(), but the entity `read` accessor must be
// supplied at `defineEntity` time in register(). These holders bridge the two;
// init() sets them before any mutation runs (the queue worker — the only
// mutation site — is set up in init() after these are bound).
let healthEntityService: HealthCheckService | undefined;

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Welcome-tour chapters (shown in the UI and listed by the assistant).
    env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(healthcheckTourContribution);
    // Opt-in anonymous usage reporting: contribute bucketed sizes (see
    // usage-reporting-backend). Inert unless an admin opted in.
    const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);

    // Describe this plugin's dashboard building blocks to AI agents.
    const dashboardBlocks = env.getExtensionPoint(dashboardBuildingBlocksExtensionPoint);
    dashboardBlocks.registerDataSource(healthMetricsDataSourceSpec, pluginMetadata);
    dashboardBlocks.registerDataSource(healthStatusDataSourceSpec, pluginMetadata);
    // ... and let a dashboard wall link show them (server-side snapshots).
    const dashboardSnapshots = env.getExtensionPoint(dashboardSnapshotExtensionPoint);
    dashboardSnapshots.registerSnapshotReader(healthStatusSnapshotReader, pluginMetadata);
    dashboardSnapshots.registerSnapshotReader(healthMetricsSnapshotReader, pluginMetadata);

    env.registerAccessRules(healthCheckAccessRules);
    env.registerCapabilities(Object.values(healthcheckCapabilities));
    env.registerSubscriptionSpecs([
      healthcheckSystemSubscription,
      healthcheckGroupSubscription,
    ]);

    // Status-page widgets owned by healthcheck (system health, uptime, banner,
    // group status). Buffered behind the extension point until status-page-backend
    // registers it — so the status-page platform never depends on healthcheck.
    registerHealthcheckStatusWidgets(
      env.getExtensionPoint(statusWidgetTypeExtensionPoint),
    );

    // ─── Automation Platform: triggers + artifact type ─────────────────
    // Buffered behind the extension point until automation-backend's
    // register() runs. Actions are wired in afterPluginsReady where
    // `emitHook` becomes available.
    const automationTriggers = env.getExtensionPoint(
      automationTriggerExtensionPoint,
    );
    for (const trigger of healthCheckTriggers) {
      automationTriggers.registerTrigger(trigger, pluginMetadata);
    }
    env
      .getExtensionPoint(automationArtifactTypeExtensionPoint)
      .registerArtifactType(assignmentArtifactType, pluginMetadata);

    // ─── Reactive `health` entity (§10.3) ──────────────────────────────
    // PLUGIN-BACKED + COMPUTED kind (Model B): the per-system aggregate has no
    // domain table and NO framework `entity_state` row. `read` COMPUTES each
    // system's `{ status, healthyChecks, totalChecks }` on demand from the same
    // durable `health_check_runs` the rest of the plugin reads (via
    // `getSystemHealthStatus`), gated on the system having at least one ENABLED
    // check association — see `createHealthEntityRead`. A system with an enabled
    // check but no runs yet resolves to the default-`healthy` baseline so a
    // first-ever unhealthy run is a real `healthy → degraded` diff. The service
    // is resolved in init() and bridged via the holder. The change →
    // trigger-event deriver keeps the
    // existing `healthcheck.system.degraded` / `.healthy` / `.health_changed`
    // automations firing off the computed state.
    const entityPoint = env.getExtensionPoint(entityExtensionPoint);
    healthEntity = entityPoint.defineEntity<HealthEntityState>({
      kind: HEALTH_ENTITY_KIND,
      state: HealthEntityStateSchema,
      read: (ids) => {
        const service = healthEntityService;
        if (!service) {
          throw new Error(
            "health entity read before init: service not yet resolved",
          );
        }
        return createHealthEntityRead({ service })(ids);
      },
    });
    entityPoint.registerChangeDeriver({
      kind: HEALTH_ENTITY_KIND,
      derive: deriveHealthTriggerEvents,
      toPayload: healthChangeToPayload,
    });
    // Raw per-check samples + cursors are intentionally NON-reactive (§5):
    // a firehose of individual runs would melt the wake-index; the
    // aggregate is the entity.
    entityPoint.declareNonReactiveState({
      table: "health_check_runs",
      reason: "raw-sample",
      note: "High-frequency individual check executions. The per-system aggregate is the `health` entity; raw runs stay a numeric_state wake source only.",
    });

    // ─── Automation health state ───────────────────────────────────────
    // automation-backend OWNS the sensing-layer health-state contract; healthcheck
    // supplies it (automation imports no health-check package). Bound lazily:
    // automations only evaluate after init, when `automationHealthState` is set.
    let automationHealthState: AutomationHealthStateProvider | undefined;
    const requireHealthState = (): AutomationHealthStateProvider => {
      if (!automationHealthState) {
        throw new Error("Automation health state used before init");
      }
      return automationHealthState;
    };
    env
      .getExtensionPoint(automationHealthStateExtensionPoint)
      .registerHealthStateProvider(
        {
          getHealthState: (input) => requireHealthState().getHealthState(input),
          getBulkHealthState: (input) =>
            requireHealthState().getBulkHealthState(input),
        },
        pluginMetadata,
      );

    // ─── Satellite check bridge ────────────────────────────────────────
    // satellite-backend OWNS the bridge contract (assignments out, results in,
    // config secrets on request); healthcheck supplies it so the satellite
    // platform never imports this domain plugin. The implementation needs
    // init-time services, so it is bound lazily: a satellite can only be
    // connected after init, by which point `satelliteBridge` is set.
    const satelliteCheckBridge = env.getExtensionPoint(
      satelliteCheckBridgeExtensionPoint,
    );
    let satelliteBridge: SatelliteCheckBridge | undefined;
    const requireSatelliteBridge = (): SatelliteCheckBridge => {
      if (!satelliteBridge) {
        throw new Error("Satellite check bridge used before init");
      }
      return satelliteBridge;
    };
    satelliteCheckBridge.registerCheckBridge(
      {
        getAssignmentsForSatellite: (input) =>
          requireSatelliteBridge().getAssignmentsForSatellite(input),
        ingestResult: (input) => requireSatelliteBridge().ingestResult(input),
        resolveConfigSecrets: (input) =>
          requireSatelliteBridge().resolveConfigSecrets(input),
      },
      pluginMetadata,
    );

    // ─── GitOps Entity Kind Registration ───────────────────────────────
    // Mutable refs — populated during init(), consumed by reconcile closures.
    let gitopsDb: SafeDatabase<typeof schema> | undefined;
    let gitopsHealthCheckRegistry: HealthCheckRegistry | undefined;
    let gitopsCollectorRegistry: CollectorRegistry | undefined;
    let gitopsQueueManager: QueueManager | undefined;
    let gitopsConfigSecrets: HealthCheckSecretsDeps | undefined;
    let gitopsCatalogClient: InferClient<typeof CatalogApi> | undefined;
    // Resolved AdvisoryLockService captured in init() for use in
    // afterPluginsReady (the boot reconcile serializes across pods on it).
    let resolvedAdvisoryLock: AdvisoryLockService | undefined;
    // SignalService captured in init() for the afterPluginsReady rollup consumer.
    let resolvedSignalService: SignalService | undefined;
    let healthCheckCache:
      | ReturnType<typeof createHealthCheckCache>
      | undefined;

    const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
    registerHealthcheckGitOpsKinds({
      kindRegistry,
      createService: () => {
        if (!gitopsDb) throw new Error("Healthcheck database not initialized");
        if (!gitopsHealthCheckRegistry)
          throw new Error("HealthCheckRegistry not initialized");
        if (!gitopsCollectorRegistry)
          throw new Error("CollectorRegistry not initialized");
        return new HealthCheckService(
          gitopsDb,
          gitopsHealthCheckRegistry,
          gitopsCollectorRegistry,
          undefined,
          undefined,
          gitopsConfigSecrets,
        );
      },
      getHealthCheckRegistry: () => {
        if (!gitopsHealthCheckRegistry)
          throw new Error("HealthCheckRegistry not initialized");
        return gitopsHealthCheckRegistry;
      },
      getCollectorRegistry: () => {
        if (!gitopsCollectorRegistry)
          throw new Error("CollectorRegistry not initialized");
        return gitopsCollectorRegistry;
      },
      getQueueManager: () => {
        if (!gitopsQueueManager)
          throw new Error("QueueManager not initialized");
        return gitopsQueueManager;
      },
      getDb: () => {
        if (!gitopsDb) throw new Error("Healthcheck database not initialized");
        return gitopsDb;
      },
      getCatalogClient: () => {
        if (!gitopsCatalogClient)
          throw new Error("Catalog client not initialized");
        return gitopsCatalogClient;
      },
      // Lazy: the cache is created in init() (after this register() call) and
      // reconcile only runs post-init, so `healthCheckCache` is populated by the
      // time GitOps mutations fire.
      getCache: () => healthCheckCache,
    });

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        healthCheckRegistry: coreServices.healthCheckRegistry,
        collectorRegistry: coreServices.collectorRegistry,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        queueManager: coreServices.queueManager,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        config: coreServices.config,
        secretResolver: secretResolverRef,
        internalSecrets: internalSecretsRef,
        advisoryLock: coreServices.advisoryLock,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
      },
      // Phase 2: Register router and setup worker
      init: async ({
        logger,
        database,
        healthCheckRegistry,
        collectorRegistry,
        rpc,
        rpcClient,
        queueManager,
        signalService: rawSignalService,
        cacheManager,
        config,
        secretResolver,
        internalSecrets,
        advisoryLock,
        resourceResolverRegistry,
      }) => {
        usageMetrics.registerSizeMetric(
          {
            key: "health_checks",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.healthCheckConfigurations);
              return Number(row?.n ?? 0);
            },
          },
          pluginMetadata,
        );
        usageMetrics.registerFeatureGauge(
          {
            name: "configurations_by_strategy",
            // Strategy ids are `<pluginId>.<strategyId>`; a third-party
            // strategy is reported under `other`.
            pluginScopedLabels: { foldInto: "other" },
            collect: async () => {
              const rows = await database
                .select({
                  label: schema.healthCheckConfigurations.strategyId,
                  n: usageCount(),
                })
                .from(schema.healthCheckConfigurations)
                .groupBy(schema.healthCheckConfigurations.strategyId);
              return Object.fromEntries(
                rows.map((row) => [row.label, Number(row.n)]),
              );
            },
          },
          pluginMetadata,
        );
        logger.debug("🏥 Initializing Health Check Backend...");

        const typedDb = database as SafeDatabase<typeof schema>;

        // Report `${{ secrets.NAME }}` references to the secrets platform.
        env.getExtensionPoint(secretReferenceExtensionPoint).contribute(
          createHealthCheckSecretReferenceContributor({ db: typedDb }),
          pluginMetadata,
        );

        // Every broadcast of a status transition or a config/assignment change
        // also tells triage that its health-check issues may have changed (it
        // evicts its shared-cache entry). Per-run signals are deliberately NOT
        // watched: they fire on every run, and the 15 s cache TTL already
        // bounds staleness of a per-check change that leaves the system status
        // unchanged.
        const triageNotifier = createTriageChangeNotifier();
        const signalService = withTriageNotify({
          signalService: rawSignalService,
          signals: [SYSTEM_STATUS_CHANGED, HEALTHCHECK_CONFIG_CHANGED],
          notifier: triageNotifier,
        });

        // Secrets channel for config credentials: extract-on-write /
        // redact-on-read / inflate-at-run. Shared by the router, the gitops
        // reconcile service, the executor, and the boot backfill.
        const configSecrets: HealthCheckSecretsDeps = {
          internalSecrets,
          secretResolver,
          // Serializes concurrent updateConfiguration writes to the SAME config
          // id so one writer's orphan-prune cannot delete a secret a concurrent
          // writer just set (which would leave a dangling marker).
          advisoryLock,
        };
        gitopsConfigSecrets = configSecrets;

        // NOTE: the config-secrets backfill runs in afterPluginsReady, NOT
        // here. Strategies contributed by OTHER plugins (e.g. logstream's
        // LogStreamHealthStrategy) register during THEIR init(), and init
        // order follows the service-ref graph - it is NOT guaranteed that
        // every contributor initialized before this plugin. Backfilling here
        // would skip configs of not-yet-registered strategies with a warn.

        // Resolve/search health-check configurations by name for the Teams admin
        // UI (team grants are stored as opaque `<type>:<configId>` rows, where
        // <type> is `healthCheckResourceTypes.configuration` — i.e.
        // `healthcheck.healthcheck`, the key the RPC middleware derives from the
        // configuration access rule's resource). This MUST match that grant key,
        // or grant names never resolve. Lets the auth backend render grants by
        // name and power the grant picker without depending on healthcheck
        // internals.
        resourceResolverRegistry.register(healthCheckResourceTypes.configuration, {
          resolveNames: async (ids) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({
                id: schema.healthCheckConfigurations.id,
                name: schema.healthCheckConfigurations.name,
              })
              .from(schema.healthCheckConfigurations)
              .where(inArray(schema.healthCheckConfigurations.id, ids));
            return new Map(rows.map((r) => [r.id, r.name]));
          },
          search: async (query, limit) => {
            const rows = await typedDb
              .select({
                id: schema.healthCheckConfigurations.id,
                name: schema.healthCheckConfigurations.name,
              })
              .from(schema.healthCheckConfigurations)
              .where(ilike(schema.healthCheckConfigurations.name, `%${query}%`))
              .limit(limit);
            return rows;
          },
        });

        // Populate mutable refs for GitOps reconcile closures
        gitopsDb = database;
        gitopsHealthCheckRegistry = healthCheckRegistry;
        gitopsCollectorRegistry = collectorRegistry;
        gitopsQueueManager = queueManager;
        gitopsCatalogClient = rpcClient.forPlugin(CatalogApi);
        resolvedAdvisoryLock = advisoryLock;
        resolvedSignalService = signalService;

        // Bind the COMPUTE-ON-READ accessor's db + service for the `health`
        // entity (defined in register()). From here onward the entity `read`
        // computes each system's aggregate from durable `health_check_runs`,
        // and the queue worker (set up just below — the only mutation site)
        // drives writes through `handle.mutate`.
        const service = new HealthCheckService(
          database,
          healthCheckRegistry,
          collectorRegistry,
        );
        healthEntityService = service;

        // Team access inheritance: a configuration follows the system(s) it is
        // assigned to. `configuration` kind: a Viewer on ANY assigned system
        // reads it; operating (pause/resume) and managing (edit, delete) need
        // the matching role on EVERY assigned system, so one team can never
        // change what also runs on another team's system. An unassigned
        // configuration inherits nothing (direct grants and global rules only);
        // one assigned only to private systems is hidden from global readers
        // without a team role.
        resourceResolverRegistry.inheritance.register({
          childType: healthCheckResourceTypes.configuration,
          parentType: "catalog.system",
          kind: "configuration",
          parentsOf: ({ childIds }) =>
            service.listSystemIdsByConfiguration(childIds),
          childrenOf: ({ parentIds }) =>
            service.listConfigurationIdsBySystems(parentIds),
        });
        // Every service instance (router, GitOps, automation actions, system
        // deletion) announces its committed link changes through this hook.
        setLinksChangedHook(() =>
          resourceResolverRegistry.inheritance.linksChanged({
            childType: healthCheckResourceTypes.configuration,
          }),
        );

        // Register this plugin's AI tools (propose/update/delete) into the AI
        // registry via the extension point - owned here, not in ai-backend.
        const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
        for (const tool of buildHealthcheckAiTools()) {
          aiToolExt.registerTool(tool, pluginMetadata);
        }
        // The onboarding playbook lives with the plugin that owns the domain.
        const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildHealthcheckGuidance()) {
          aiGuidanceExt.contribute(section, pluginMetadata);
        }





        // Per-entity status cache shared between the router, queue executor,
        // AI signals contributor, and afterPluginsReady cleanup hooks. It is the
        // single sanctioned reader (compute-on-read via `service`) AND
        // invalidator of a system's derived health status. It runs on the
        // platform CacheManager, so cross-pod coherence comes from the SHARED
        // backend (a distributed provider such as Redis makes an eviction
        // visible to every pod); no application-level broadcast is needed.
        // Bulk heartbeat strips (getBulkSystemHeartbeat, the wall screen): a
        // set-based read cached per system on the SAME shared backend, evicted
        // whenever that system's status entry is evicted.
        const heartbeatReader = createHeartbeatReader({
          db: database as SafeDatabase<typeof schema>,
          scope: createCachedScope({
            cacheManager,
            pluginId: pluginMetadata.pluginId,
            onError: (op, error) =>
              logger.warn(`healthcheck heartbeat cache ${op} failed: ${String(error)}`),
          }),
        });
        const cache = createHealthCheckCache({
          cacheManager,
          logger,
          service,
          onStatusChanged: (systemId) =>
            systemId === null
              ? heartbeatReader.invalidateAll()
              : heartbeatReader.invalidateSystem(systemId),
        });
        healthCheckCache = cache;

        // Contribute one triage issue per failing check (and environment) to
        // Home and the AI `system.issues` tool. Triage gates the result on
        // `healthcheck.status` (global rule or a team grant on the system). The
        // candidate set derives from the durable `system_health_checks` table
        // (global, identical on every pod); the per-system status reads go
        // through the SHARED CACHE, reusing the warm badge/dashboard entries.
        // The wall screen's per-system strips (Home kiosk and wall links).
        env.getExtensionPoint(triageTimelineExtensionPoint).contribute(
          createHeartbeatTimelineProvider({ reader: heartbeatReader }),
          pluginMetadata,
        );

        env.getExtensionPoint(triageIssuesExtensionPoint).contribute(
          createHealthcheckTriageSource({
            candidateSource: service,
            cache,
            sinceReader: createFailingSinceReader({ db: typedDb }),
            notifier: triageNotifier,
          }),
          pluginMetadata,
        );

        // System hub: status, failing checks and health-check activity for one
        // system, read from the shared run / transition / change-log tables.
        env.getExtensionPoint(systemHubExtensionPoint).contribute(
          createHealthcheckHubContributor({
            db: database,
            getSystemHealthOverview: (systemId) =>
              service.getSystemHealthOverview(systemId),
          }),
          pluginMetadata,
        );

        // Create catalog client for notification delegation
        const catalogClient = rpcClient.forPlugin(CatalogApi);

        // Create maintenance client for notification suppression checks
        const maintenanceClient = rpcClient.forPlugin(MaintenanceApi);

        // Create incident client for notification suppression checks
        const incidentClient = rpcClient.forPlugin(IncidentApi);

        // Notification client for spec-bound dispatch
        const notificationClient = rpcClient.forPlugin(NotificationApi);

        // Create gitops client for provenance lock checks
        const gitOpsClient = rpcClient.forPlugin(GitOpsApi);

        // Setup queue-based health check worker
        await setupHealthCheckWorker({
          notificationClient,
          db: database,
          advisoryLock,
          registry: healthCheckRegistry,
          collectorRegistry,
          logger,
          queueManager,
          signalService,
          catalogClient,
          maintenanceClient,
          incidentClient,
          getEmitHook: () => storedEmitHook,
          getHealthEntity: () => healthEntity,
          cache,
          secretResolver,
          internalSecrets,
          // Lets a satellite-ONLY check notice that none of its satellites are
          // online and record a degraded run, instead of silently recording
          // nothing and leaving its last status on screen forever. Resolved by
          // RPC so this plugin keeps no direct dependency on satellite-backend.
          getOnlineSatelliteIds: async () => {
            const satelliteClient = rpcClient.forPlugin(SatelliteApi);
            const result = await satelliteClient.getOnlineSatelliteIds();
            return result.satelliteIds;
          },
        });

        // Setup retention job for tiered storage (daily aggregation)
        await setupRetentionJob({
          db: database,
          logger,
          queueManager,
        });

        // The hardcoded auto-incident open/close path was removed — auto-
        // incident behaviour is now built entirely by user automations
        // (e.g. `healthcheck.system_degraded` + `for:` → `incident.create`).
        // Flapping is detected by the automation engine's windowed-count gate
        // on the `system_health_changed` trigger — healthcheck emits only the
        // raw aggregated-health change (via the reactive `health` entity).

        // Bind the service deps ONCE so an ingested satellite result drives
        // the exact same post-run path (`persistRunAndReact`) as a local run:
        // reactive entity write, cache reconcile, signals, automation hooks,
        // transition, and notification. The caller only supplies the per-run
        // fields, so the two callers cannot drift.
        const reactToSatelliteRun = (run: HealthRunReaction) =>
          persistRunAndReact({
            db: database,
            service,
            cache,
            signalService,
            notificationClient,
            catalogClient,
            maintenanceClient,
            incidentClient,
            getHealthEntity: () => healthEntity,
            getEmitHook: () => storedEmitHook,
            collectorRegistry,
            advisoryLock,
            logger,
            ...run,
          });

        const healthCheckRouter = createHealthCheckRouter({
          database: database as SafeDatabase<typeof schema>,
          heartbeatReader,
          registry: healthCheckRegistry,
          collectorRegistry,
          gitOpsClient,
          getEmitHook: () => storedEmitHook,
          cache,
          configService: config,
          catalogClient,
          maintenanceClient,
          logger,
          signalService,
          configSecrets,
          // Fold active incident health overrides into the user-facing system
          // health reads (worst-wins). Reuses the incident client already built
          // above; maps the incident rows to the source-agnostic override shape
          // the fold expects. Kept out of the shared deriver so SLO/AI/entity
          // paths stay checks-only (see router.ts).
          incidentHealthOverrideReader: {
            getActiveOverrides: async (systemIds) => {
              const { overrides } =
                await incidentClient.getActiveHealthOverrides({ systemIds });
              const mapped: Record<
                string,
                {
                  status: "degraded" | "unhealthy";
                  source: string;
                  reason: string;
                  sourceId?: string;
                }[]
              > = {};
              for (const [systemId, list] of Object.entries(overrides)) {
                mapped[systemId] = list.map((o) => ({
                  status: o.status,
                  source: "incident",
                  reason: o.incidentTitle,
                  sourceId: o.incidentId,
                }));
              }
              return mapped;
            },
          },
          recomputeSystemRollupHealth: async (systemId) => {
            await recomputeSystemRollupHealth({
              systemId,
              // Reuse the COMPUTE-ON-READ service instance bound to the
              // `health` entity read accessor — it's the same db/registry
              // the rollup write inside `executeHealthCheckJob` uses.
              service,
              getHealthEntity: () => healthEntity,
              advisoryLock,
              logger,
            });
          },
        });
        rpc.registerRouter(healthCheckRouter, healthCheckContract);

        // One service wired exactly like the router's (config secrets, catalog),
        // shared by the contributions below so they behave identically to the
        // RPCs they replace.
        const wiredService = new HealthCheckService(
          database as SafeDatabase<typeof schema>,
          healthCheckRegistry,
          collectorRegistry,
          config,
          catalogClient,
          configSecrets,
        );

        // Contribute the satellite check bridge.
        satelliteBridge = createSatelliteCheckBridge({
          service: wiredService,
          cache,
          catalogClient,
          reactToSatelliteRun,
          registry: healthCheckRegistry,
          collectorRegistry,
          secretDeps: { internalSecrets, secretResolver },
        });

        // Contribute live health state to the automation sensing layer.
        automationHealthState = createAutomationHealthStateProvider({
          service: wiredService,
          maintenanceClient,
          logger,
        });

        // Register command palette commands
        registerSearchProvider({
          pluginMetadata,
          commands: [
            {
              id: "create",
              title: "Create health check",
              subtitle: "Create a new health check configuration",
              iconName: "HeartPulse",
              route:
                resolveRoute(healthcheckRoutes.routes.config) +
                "?action=create",
              requiredAccessRules: [healthCheckAccess.configuration.manage],
            },
            {
              id: "manage",
              title: "Manage health checks",
              subtitle: "Manage health check configurations",
              iconName: "HeartPulse",
              shortcuts: ["meta+shift+h", "ctrl+shift+h"],
              route: resolveRoute(healthcheckRoutes.routes.config),
              requiredAccessRules: [healthCheckAccess.configuration.manage],
            },
          ],
        });

        logger.debug("✅ Health Check Backend initialized.");
      },
      afterPluginsReady: async ({
        database,
        queueManager,
        logger,
        onHook,
        emitHook,
        rpcClient,
        healthCheckRegistry,
        collectorRegistry,
      }) => {
        // Store emitHook for the queue worker (Closure-based Hook Getter pattern)
        storedEmitHook = emitHook;

        // Move any pre-channel inline secrets out of stored rows (idempotent,
        // advisory-locked, fail-open: a backfill failure must not block boot).
        // Runs HERE - after every plugin's init() - because strategies are
        // contributed by other plugins during their init (e.g. logstream's
        // health strategy), and only afterPluginsReady guarantees the registry
        // is complete; running in init raced contributor init order.
        if (gitopsConfigSecrets && resolvedAdvisoryLock) {
          try {
            await backfillConfigSecrets({
              db: database,
              registry: healthCheckRegistry,
              collectorRegistry,
              internalSecrets: gitopsConfigSecrets.internalSecrets,
              advisoryLock: resolvedAdvisoryLock,
              logger,
            });
          } catch (error) {
            logger.warn(
              "Config-secrets backfill failed; continuing boot",
              error,
            );
          }
        }

        // No cross-pod status-cache broadcast: the status cache runs on the
        // platform CacheManager, so a distributed backend (Redis) makes every
        // eviction visible to all pods through the shared store. The prior
        // per-pod-cache + broadcast layer was removed in favour of that.

        // Converge the per-environment recurring job set at boot (schedule
        // desired (config, system, env) jobs, cancel orphans incl. old-format
        // ones). The periodic reconcile below keeps it converged as catalog
        // membership changes.
        const reconcileCatalogClient = rpcClient.forPlugin(CatalogApi);
        await reconcileHealthCheckJobs({
          db: database,
          queueManager,
          catalogClient: reconcileCatalogClient,
          logger,
          advisoryLock: resolvedAdvisoryLock,
        });

        // Notification subscription specs. Per-resource group lifecycle
        // is owned by notification-backend now — healthcheck just
        // declares the specs it dispatches under.
        const afterNotificationClient = rpcClient.forPlugin(NotificationApi);
        await Promise.all([
          afterNotificationClient.registerSubscriptionSpec(
            specToRegistration(healthcheckSystemSubscription),
          ),
          afterNotificationClient.registerSubscriptionSpec(
            specToRegistration(healthcheckGroupSubscription),
          ),
        ]);

        // Register GitOps documentation now that registries are populated
        registerHealthcheckGitOpsDocumentation({
          kindRegistry,
          healthCheckRegistry,
          collectorRegistry,
        });

        // Subscribe to catalog system deletion to clean up associations
        const service = new HealthCheckService(
          database,
          healthCheckRegistry,
          collectorRegistry,
        );

        // Register automation actions now that `emitHook` + `queueManager`
        // are both available.
        const automationActions = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        for (const action of createHealthCheckActions({
          service,
          queueManager,
          catalogClient: reconcileCatalogClient,
          emitHook,
        })) {
          automationActions.registerAction(action, pluginMetadata);
        }

        // Phase 2: event-driven debounced system-rollup consumer. Under
        // per-environment jobs each run writes only its own env entity; this
        // subscribes to per-env `health` changes and debounces a recompute of
        // the bare `<systemId>` rollup entity (+ SYSTEM_STATUS_CHANGED). Needs
        // the cache/signal/lock resolved in init().
        if (resolvedAdvisoryLock && resolvedSignalService && healthCheckCache) {
          await setupRollupConsumer({
            queueManager,
            onEntityChanged: entityPoint.onEntityChanged,
            service,
            advisoryLock: resolvedAdvisoryLock,
            signalService: resolvedSignalService,
            cache: healthCheckCache,
            getHealthEntity: () => healthEntity,
            logger,
          });
        } else {
          logger.warn(
            "Health rollup consumer NOT wired: advisoryLock/signalService/cache unresolved after init",
          );
        }

        // React to catalog system deletion (tombstone) via the reactive
        // `catalog-system` entity instead of the (removed) `system.deleted`
        // hook (§10.4). `work-queue` delivery preserved: association cleanup
        // must run once per cluster, not per-instance.
        entityPoint.onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstone only
            const systemId = change.id;
            logger.debug(
              `Cleaning up health check associations for deleted system: ${systemId}`,
            );
            await service.removeAllSystemAssociations(systemId);
            await healthCheckCache?.invalidateSystem(systemId);
          },
          delivery: { mode: "work-queue", workerGroup: "system-cleanup" },
        });

        // Push fresh assignments to connected satellites whenever they change.
        onHook(healthCheckHooks.assignmentChanged, async () => {
          await satelliteCheckBridge.notifyAssignmentsChanged();
        });

        // Subscribe to satellite deletion to scrub satellite IDs from associations
        onHook(
          satelliteHooks.satelliteRemoved,
          async (payload) => {
            logger.debug(
              `Scrubbing satellite ${payload.satelliteId} from health check associations`,
            );
            await service.scrubSatelliteFromAssociations(payload.satelliteId);
            // Satellite removal can change the includedness of many systems'
            // checks; invalidate everything since we don't know which.
            await healthCheckCache?.invalidateAllSystems();
          },
          { mode: "work-queue", workerGroup: "satellite-cleanup" },
        );

        logger.debug("✅ Health Check Backend afterPluginsReady complete.");
      },
    });
  },
});

// Re-export hooks for other plugins to use
export { healthCheckHooks } from "./hooks";

// Re-export the config-secrets channel so satellite-backend can resolve a
// satellite's assignment config secrets just-in-time (the same walk +
// marker/reference semantics the core executor uses).
export {
  collectConfigSecretValues,
  type HealthCheckSecretsDeps,
} from "./config-secrets";

// Re-export the reactive `health` entity surface so cross-plugin consumers
// (slo, dependency) can subscribe via onEntityChanged + classify changes
// without duplicating the kind id / transition predicate (§10.3).
export {
  HEALTH_ENTITY_KIND,
  classifyHealthChange,
  type HealthChangeClassification,
  type HealthEntityState,
} from "./health-entity";
