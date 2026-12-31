import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";
import { healthcheckUpgradeNotices } from "./upgrade-notices";
import { legacyApi } from "./legacy-api";
import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import { setBeforeLinksChangeHook, setLinksChangedHook } from "./links-changed";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import { healthCheckProblem } from "@checkstack/healthcheck-common";
import { getHealthProblemHandle, setHealthProblemHandle } from "./problem-reporter";
import { repairHealthProblemNames } from "./problem-name-repair";
import { dispatchHealthProblemMessage } from "./health-problem-notification";
import {
  dashboardBlockExtensionPoint,
} from "@checkstack/dashboards-backend-api";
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
import {
  healthCheckHooks,
  healthcheckServices,
} from "@checkstack/healthcheck-backend-api";
import { registerHealthCheckRegistries } from "./registries";
import { createPushRunRecorder } from "./push-run-recorder";
import {
  createEnvironmentDeletedListener,
  createSatelliteAssignmentsChangedListener,
  createSystemEnvironmentsChangedListener,
} from "./catalog-changes";
import {
  createReconcileJob,
  reconcileAfterChange,
  reconcileHealthCheckJobs,
} from "./schedule-reconciler";
import { SatelliteApi } from "@checkstack/satellite-common";
import { createRetentionJob } from "./retention-job";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { count as usageCount } from "drizzle-orm";
import * as schema from "./schema";
import {
  healthCheckResource,
  healthcheckCapabilities,
  pluginMetadata,
  healthCheckContract,
  healthcheckRoutes,
  healthCheckTarget,
  healthStatusAlertType,
  healthMetricsDataSourceSpec,
  healthStatusDataSourceSpec,
  SYSTEM_STATUS_CHANGED,
  HEALTHCHECK_CONFIG_CHANGED,
  notificationDefaultsSettings } from "@checkstack/healthcheck-common";
import {
  NotificationApi,
} from "@checkstack/notification-common";
import {
  aiToolExtensionPoint,
  aiGuidanceExtensionPoint,
  aiScriptContextExtensionPoint,
} from "@checkstack/ai-backend-api";
import { HEALTHCHECK_SCRIPT_CONTEXTS } from "./ai/healthcheck-script-tools";
import {
  createTriageChangeNotifier,
  triageCoverageGapExtensionPoint,
  triageIssueSourceExtensionPoint,
  triageTimelineExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
import { createNoChecksCoverageGap } from "./coverage-gap";
import { createHeartbeatTimelineProvider } from "./triage/timeline";
import {
  buildHealthcheckAiTools,
  buildHealthcheckGuidance,
} from "./ai/register-ai-tools";
import { createHealthcheckTriageSource } from "./triage/issue-source";
import { createFailingSinceReader } from "./triage/failing-since";
import {
  statusWidgetTypeExtensionPoint,
} from "@checkstack/status-page-backend-api";
import { createHealthCheckConfigValidators } from "./config-registry-validator";
import { registerHealthcheckStatusWidgets } from "./status-page/widgets";
import { registerHealthcheckEmbedWidgets } from "./embed-widget";
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";
import {
  configRegistryValidatorExtensionPoint,
  runUpgradeStep,
  createBackendPlugin,
  coreHooks,
  coreServices,
  type EmitHookFn,
  type SafeDatabase,
  containsPattern,
  namesToResources,
} from "@checkstack/backend-api";
import { automationHealthStateExtensionPoint } from "@checkstack/automation-backend-api/host";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint, automationOutcomeExtensionPoint, automationTemplateExtensionPoint, automationTriggerExtensionPoint, entityExtensionPoint, type EntityHandle } from "@checkstack/automation-backend-api";
import { healthCheckAutomationTemplates } from "./automation-templates";
import { registerHealthOutcomes } from "./automation-outcomes";
import {
  healthEntity as healthEntityType,
  createHealthEntityRead,
  type HealthEntityState,
} from "./health-entity";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";
import {
  secretReferenceExtensionPoint,
} from "@checkstack/secrets-backend-api";
import {
  createHealthCheckSecretReferenceContributor,
} from "./secret-usage-contributor";
import type { HealthCheckSecretsDeps } from "./config-secrets";
import { backfillConfigSecrets } from "./config-secrets-backfill";
import {
  scrubMissingSatellites,
  removeSystemAndAnnounce,
  scrubSatelliteAndAnnounce,
} from "./configuration-lifecycle";
import { createHealthCheckRouter } from "./router";
import { withRunExplanations } from "./run-explanation";
import { HealthCheckService, createHealthCheckWriteService } from "./service";
import {
  assignmentArtifactType,
  createHealthCheckActions,
  healthCheckTriggers,
  namedHealthPayloads,
} from "./automations";
import {
  registerHealthcheckGitOpsKinds,
  registerHealthcheckGitOpsDocumentation,
} from "./healthcheck-gitops-kinds";
import {
  onCatalogResourceDeleted,
  systemHubExtensionPoint,
} from "@checkstack/catalog-backend-api";
import { createHealthcheckHubContributor } from "./system-hub/contributor";
import { satelliteCheckBridgeExtensionPoint } from "@checkstack/satellite-backend-api/host";
import { satelliteHooks } from "@checkstack/satellite-common";
import { createSatelliteCheckBridge } from "./satellite-bridge";
import type { SatelliteReadinessReader } from "./satellite-readiness-guard";
import { createAutomationHealthStateProvider } from "./automation-health-state";
import { CatalogApi, catalogResourceTypes, catalogSystemResource } from "@checkstack/catalog-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import { IncidentApi } from "@checkstack/incident-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { resolveRoute } from "@checkstack/common";
import { enqueueRollup, setupRollupConsumer } from "./rollup-consumer";
import { trackSystemEnvironments } from "./system-environments";
import { createHealthCheckCache } from "./cache";
import { createHeartbeatReader } from "./heartbeat";
import { createCachedScope } from "@checkstack/cache-utils";
import { createTestNowRateLimiter } from "./test-now";
import { inArray, ilike } from "drizzle-orm";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { healthcheckTourContribution } from "@checkstack/healthcheck-common";

// Late-bound emitHook: init() builds the router/worker, but the hook emitter
// only exists from afterPluginsReady onward. Pod-local handle, not state.
let storedEmitHook: EmitHookFn | undefined;

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Team access inheritance: a configuration follows the system(s) it is
    // assigned to. `configuration` kind: a Viewer on ANY assigned system
    // reads it; operating (pause/resume) and managing (edit, delete) need
    // the matching role on EVERY assigned system, so one team can never
    // change what also runs on another team's system. An unassigned
    // configuration inherits nothing (direct grants and global rules only);
    // one assigned only to private systems is hidden from global readers
    // without a team role.
    const healthCheckRegistration = env.registerResource({
      resource: healthCheckResource,
      inherits: { parent: catalogSystemResource, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(healthcheckCapabilities));

    const { templates: contributedTemplates } = registerHealthCheckRegistries({ env });

    // The recorder push plugins use to turn a received ping (or a missed call)
    // into a run through the same post-run path as a pulled one. Registered
    // here so a push plugin resolves it whatever the init order; its deps are
    // bound in `init()` below.
    const pushRunRecorder = createPushRunRecorder();
    env.registerService({
      ref: healthcheckServices.pushRunRecorder,
      impl: pushRunRecorder.recorder,
    });

    env.registerInit({
      clients: { catalog: CatalogApi, incident: IncidentApi, maintenance: MaintenanceApi, notification: NotificationApi, satellite: SatelliteApi },
      schema,
      deps: {
        logger: coreServices.logger,
        healthCheckRegistry: healthcheckServices.healthCheckRegistry,
        collectorRegistry: healthcheckServices.collectorRegistry,
        rpc: coreServices.rpc,
        queueManager: coreServices.queueManager,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        settings: coreServices.settings,
        secrets: coreServices.secrets,
        advisoryLock: coreServices.advisoryLock,
        rateLimiter: coreServices.rateLimiter,
      },
      // Phase 2: Register router and setup worker
      init: async ({ clients: { satellite: satelliteClient, catalog: plainCatalogClient, maintenance: maintenanceClient, incident: incidentClient, notification: notificationClient },
        logger,
        database,
        healthCheckRegistry,
        collectorRegistry,
        rpc,
        queueManager,
        signalService: rawSignalService,
        cacheManager,
        settings,
        advisoryLock,
        rateLimiter,
        secrets,
      }) => {
        const { resolver: secretResolver, internal: internalSecrets } = secrets;
        // Every read of a system's environments keeps the status in step with
        // them (see system-environments.ts).
        const catalogClient = trackSystemEnvironments({
          client: plainCatalogClient,
          db: database,
          logger,
          // Queued, not computed here: the reconciler can report many systems at
          // once while it holds its lock, and a queued recompute is retried.
          onChanged: async (systemId) => {
            await cache.invalidateSystem(systemId);
            await enqueueRollup({ queueManager, systemId, now: Date.now() });
          },
        });
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(healthcheckTourContribution);
        // Opt-in anonymous usage reporting: contribute bucketed sizes (see
        // usage-reporting-backend). Inert unless an admin opted in.
        const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);

        // Describe this plugin's dashboard building blocks to AI agents.
        // ... each with its wall-screen snapshot reader (server-side snapshots).
        const dashboardBlocks = env.getExtensionPoint(dashboardBlockExtensionPoint);
        dashboardBlocks.register({
          kind: "dataSource",
          ...healthMetricsDataSourceSpec,
          snapshot: healthMetricsSnapshotReader,
        });
        dashboardBlocks.register({
          kind: "dataSource",
          ...healthStatusDataSourceSpec,
          snapshot: healthStatusSnapshotReader,
        });

        // Status-page widgets owned by healthcheck (system health, uptime, banner,
        // group status). Buffered behind the extension point until status-page-backend
        // registers it — so the status-page platform never depends on healthcheck.
        registerHealthcheckStatusWidgets(
          env.getExtensionPoint(statusWidgetTypeExtensionPoint),
        );

        // Embed widgets owned by healthcheck (the entity-card Health summary
        // and the home Recent runs strip). Buffered behind the extension point
        // until embed-backend registers it, so the embed platform never depends
        // on healthcheck.
        registerHealthcheckEmbedWidgets(
          env.getExtensionPoint(widgetExtensionPoint),
        );

        // ─── Automation Platform: triggers + artifact type ─────────────────
        // Buffered behind the extension point until automation-backend's
        // register() runs. Actions are wired in afterPluginsReady where
        // `emitHook` becomes available.
        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );
        for (const trigger of healthCheckTriggers) {
          automationTriggers.register(trigger);
        }
        // Ready-made automations for the template gallery.
        const automationTemplates = env.getExtensionPoint(
          automationTemplateExtensionPoint,
        );
        for (const template of healthCheckAutomationTemplates) {
          automationTemplates.register(template);
        }
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(assignmentArtifactType);


        // Make health checks followable and declare the health-status alert
        // type (the platform persists both once every plugin is ready).
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(healthCheckTarget);
        follows.registerAlertType(healthStatusAlertType);
        const upgradeNotices = env.getExtensionPoint(upgradeNoticeExtensionPoint);
        for (const notice of healthcheckUpgradeNotices({ db: database })) {
          upgradeNotices.register(notice);
        }

        usageMetrics.register({ kind: "size",
            id: "health_checks",
            label: "Health checks",
            description: "Number of health check configurations (bucketed).",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.healthCheckConfigurations);
              return Number(row?.n ?? 0);
            },
          },
        );
        usageMetrics.register({ kind: "gauge",
            id: "configurations_by_strategy",
            label: "Health checks by check type",
            description: "How many health checks use each check type; types from third-party plugins are folded into \"other\".",
            unit: "health checks",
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
        );
        logger.debug("🏥 Initializing Health Check Backend...");

        const typedDb = database as SafeDatabase<typeof schema>;

        // Report `${{ secrets.NAME }}` references to the secrets platform.
        env.getExtensionPoint(secretReferenceExtensionPoint).register(
          createHealthCheckSecretReferenceContributor({ db: typedDb }),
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
        healthCheckRegistration.provide({
          resolver: {
          resolve: async ({ ids }) => {
            if (ids.length === 0) return namesToResources({ names: new Map() });
            const rows = await typedDb
              .select({
                id: schema.healthCheckConfigurations.id,
                name: schema.healthCheckConfigurations.name,
              })
              .from(schema.healthCheckConfigurations)
              .where(inArray(schema.healthCheckConfigurations.id, ids));
            return namesToResources({ names: new Map(rows.map((r) => [r.id, r.name])) });
          },
          search: async ({ query, limit }) => {
            const rows = await typedDb
              .select({
                id: schema.healthCheckConfigurations.id,
                name: schema.healthCheckConfigurations.name,
              })
              .from(schema.healthCheckConfigurations)
              .where(ilike(schema.healthCheckConfigurations.name, containsPattern(query)))
              .orderBy(schema.healthCheckConfigurations.name, schema.healthCheckConfigurations.id)
              .limit(limit);
            return { items: rows };
          },
          },
        });


        const service = new HealthCheckService(
          database,
          healthCheckRegistry,
          collectorRegistry,
        );
        // ─── Reactive `health` entity (§10.3) ──────────────────────────────
        // PLUGIN-BACKED + COMPUTED kind (Model B): the per-system aggregate has no
        // domain table and NO framework `entity_state` row. `read` COMPUTES each
        // system's `{ status, healthyChecks, totalChecks }` on demand from the same
        // durable `health_check_runs` the rest of the plugin reads (via
        // `getSystemHealthStatus`), gated on the system having at least one ENABLED
        // check association — see `createHealthEntityRead`. A system with an enabled
        // check but no runs yet resolves to the default-`healthy` baseline so a
        // first-ever unhealthy run is a real `healthy → degraded` diff. The change →
        // trigger-event deriver keeps the
        // existing `healthcheck.system.degraded` / `.healthy` / `.health_changed`
        // automations firing off the computed state.
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const healthPayloads = namedHealthPayloads({
          resolveSystemName: async ({ systemId }) => {
            const system = await catalogClient.getSystem({ systemId });
            return system?.name;
          },
        });
        const healthEntity: EntityHandle<HealthEntityState> =
          entityPoint.defineEntity({
          ...healthEntityType,
          read: (ids) => createHealthEntityRead({ service })(ids),
          triggers: healthPayloads.triggers,
          toPayload: healthPayloads.toPayload,
        });
        // Raw per-check samples + cursors are intentionally NON-reactive (§5):
        // a firehose of individual runs would melt the wake-index; the
        // aggregate is the entity.
        // Outcome triggers / conditions over the `health` entity ("System
        // goes down", "System is degraded", ...).
        registerHealthOutcomes({
          outcomes: env.getExtensionPoint(automationOutcomeExtensionPoint),
          deps: {
            listEnabledAssignmentEnvironments: (systemIds) =>
              service.listEnabledAssignmentEnvironments(systemIds),
            resolveSystemEnvironmentIds: async ({ systemId }) => {
              const environments =
                await catalogClient.resolveSystemEnvironments({ systemId });
              return environments.map((environment) => environment.id);
            },
            statusSince: ({ entityId }) =>
              healthEntity.inStateSince({ id: entityId, field: "status" }),
          },
        });
        entityPoint.declareNonReactiveState({
          table: "health_check_runs",
          reason: "raw-sample",
          note: "Individual check runs, many per minute. The value per system is `health`; raw runs stay a numeric_state wake source only.",
        });

        healthCheckRegistration.provide({
          links: {
            parentsOf: ({ childIds }) =>
              service.listSystemIdsByConfiguration(childIds),
            childrenOf: ({ parentIds }) =>
              service.listConfigurationIdsBySystems(parentIds),
          },
        });
        // Every service instance (router, GitOps, automation actions, system
        // deletion) announces its committed link changes through this hook.
        setLinksChangedHook(() => healthCheckRegistration.linksChanged());
        setBeforeLinksChangeHook((args) =>
          healthCheckRegistration.beforeLinksChange(args),
        );

        const configValidators = env.getExtensionPoint(
          configRegistryValidatorExtensionPoint,
        );
        for (const validator of createHealthCheckConfigValidators({
          registry: healthCheckRegistry,
          collectorRegistry,
          strategyIdOf: async (id) => {
            const configuration = await service.getConfiguration(id);
            return configuration?.strategyId;
          },
        })) {
          configValidators.register(validator);
        }
        // Register this plugin's AI tools (propose/update/delete) into the AI
        // registry via the extension point - owned here, not in ai-backend.
        const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
        for (const tool of buildHealthcheckAiTools()) {
          aiToolExt.register(tool);
        }
        // The onboarding playbook lives with the plugin that owns the domain.
        const aiScriptContextExt = env.getExtensionPoint(
          aiScriptContextExtensionPoint,
        );
        for (const context of HEALTHCHECK_SCRIPT_CONTEXTS) {
          aiScriptContextExt.register(context);
        }
        const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildHealthcheckGuidance()) {
          aiGuidanceExt.register(section);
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
            onError: ({ op, error }) =>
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

        // Recompute and persist one system's rollup `health` entity. Reuses the
        // COMPUTE-ON-READ service bound to the `health` entity read accessor
        // (the same db/registry the rollup write in `executeHealthCheckJob`
        // uses). Shared by the router and GitOps through config-mutations.ts.
        // A failed one is handed to the rollup worker, whose jobs are retried:
        // no other run may recompute this system for a long time.
        const recomputeRollup = async (systemId: string) => {
          try {
            await recomputeSystemRollupHealth({
              systemId,
              service,
              getHealthEntity: () => healthEntity,
              advisoryLock,
              logger,
              db: database,
              throwOnFailure: true,
            });
          } catch {
            // Logged by the recompute itself.
            await enqueueRollup({ queueManager, systemId, now: Date.now() });
          }
        };

        // One service wired exactly like the router's (settings, catalog,
        // config secrets), shared by every other write surface (GitOps, the
        // contributions below, automation actions) so they behave identically
        // to the RPCs.
        const wiredService = createHealthCheckWriteService({
          database: database as SafeDatabase<typeof schema>,
          registry: healthCheckRegistry,
          collectorRegistry,
          settings,
          catalogClient,
          secrets: configSecrets,
        });

        // What satellites report they can run, read over the satellite plugin's
        // S2S RPC (Postgres-backed, so every pod answers alike).
        const readSatelliteReadiness: SatelliteReadinessReader = async (
          satelliteIds,
        ) => {
          const { satellites } =
            await satelliteClient.getSatelliteStrategyReadiness({
              satelliteIds: [...satelliteIds],
            });
          return satellites;
        };

        // ─── GitOps Entity Kind Registration ───────────────────────────────
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        registerHealthcheckGitOpsKinds({
          kindRegistry,
          createService: () => wiredService,
          getHealthCheckRegistry: () => healthCheckRegistry,
          getCollectorRegistry: () => collectorRegistry,
          getQueueManager: () => queueManager,
          getDb: () => database,
          getCatalogClient: () => catalogClient,
          getCache: () => cache,
          getEmitHook: () => storedEmitHook,
          getSignalService: () => signalService,
          recomputeSystemRollupHealth: recomputeRollup,
          readSatellites: readSatelliteReadiness,
        });

        // Contribute one triage issue per failing check (and environment) to
        // Home and the AI `system.issues` tool. Triage gates the result on
        // `healthcheck.status` (global rule or a team grant on the system). The
        // candidate set derives from the durable `system_health_checks` table
        // (global, identical on every pod); the per-system status reads go
        // through the SHARED CACHE, reusing the warm badge/dashboard entries.
        // The wall screen's per-system strips (Home kiosk and wall links).
        env.getExtensionPoint(triageTimelineExtensionPoint).register(
          createHeartbeatTimelineProvider({ reader: heartbeatReader }),
        );

        // Home's "without checks" coverage gap.
        env
          .getExtensionPoint(triageCoverageGapExtensionPoint)
          .register(createNoChecksCoverageGap({ db: typedDb }));

        env.getExtensionPoint(triageIssueSourceExtensionPoint).register(
          createHealthcheckTriageSource({
            candidateSource: service,
            cache,
            sinceReader: createFailingSinceReader({ db: typedDb }),
            // Bound in `init` below, after this source registers.
            problems: () => getHealthProblemHandle(),
            notifier: triageNotifier,
          }),
        );

        // System hub: status, failing checks and health-check activity for one
        // system, read from the shared run / transition / change-log tables.
        env.getExtensionPoint(systemHubExtensionPoint).register(
          createHealthcheckHubContributor({
            db: database,
            getSystemHealthOverview: (systemId) =>
              service.getSystemHealthOverview(systemId),
            explainRuns: async (runs) =>
              withRunExplanations({
                runs,
                checksById: await service.getExplainedChecks({
                  ids: runs.map((run) => run.configurationId),
                }),
                collectorRegistry,
                strategyRegistry: healthCheckRegistry,
              }),
          }),
        );

        // Setup queue-based health check worker
        // Health-check failures are problems: one per check x system x
        // environment. The problems platform owns the lifecycle and sends
        // each message through its outbox; this plugin only reports runs.
        setHealthProblemHandle(
          env.getExtensionPoint(problemKindExtensionPoint).register({ kind: healthCheckProblem,
            notify: async (context) => {
              await dispatchHealthProblemMessage({
                context,
                notifyFollowers: (input) => notificationClient.notifyFollowers(input),
                getPolicy: (args) => service.getAssignmentNotificationPolicy(args),
              });
            },
          }),
        );

        await setupHealthCheckWorker({
          db: database,
          advisoryLock,
          registry: healthCheckRegistry,
          collectorRegistry,
          logger,
          registerWorker: env.registerWorker,
          signalService,
          catalogClient,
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
            const result = await satelliteClient.getOnlineSatelliteIds();
            return result.satelliteIds;
          },
        });

        // Setup retention job for tiered storage (daily aggregation)
        env.registerJob(createRetentionJob({ db: database }));

        // The hardcoded auto-incident open/close path was removed — auto-
        // incident behavior is now built entirely by user automations
        // (e.g. `healthcheck.system_degraded` + `for:` → `incident.create`).
        // Flapping is detected by the automation engine's windowed-count gate
        // on the `system_health_changed` trigger — healthcheck emits only the
        // raw aggregated-health change (via the reactive `health` entity).

        // Bind the service deps ONCE so an ingested satellite result drives
        // the exact same post-run path (`persistRunAndReact`) as a local run:
        // reactive entity write, cache reconcile, signals, automation hooks,
        // transition, and notification. The caller only supplies the per-run
        // fields, so the two callers cannot drift.
        pushRunRecorder.bind({
          db: database,
          service,
          cache,
          signalService,
          getHealthEntity: () => healthEntity,
          getEmitHook: () => storedEmitHook,
          registry: healthCheckRegistry,
          collectorRegistry,
          advisoryLock,
          logger,
          catalogClient,
          maintenanceClient,
        });

        const reactToSatelliteRun = (run: HealthRunReaction) =>
          persistRunAndReact({
            db: database,
            service,
            cache,
            signalService,
            getHealthEntity: () => healthEntity,
            getEmitHook: () => storedEmitHook,
            collectorRegistry,
            advisoryLock,
            logger,
            ...run,
          });

        const healthCheckRouter = createHealthCheckRouter({
          readSatellites: readSatelliteReadiness,
          database: database as SafeDatabase<typeof schema>,
          heartbeatReader,
          registry: healthCheckRegistry,
          contributedTemplates: ({ strategyId, takenIds }) =>
            contributedTemplates.templatesFor({ strategyId, takenIds }),
          collectorRegistry,
          getEmitHook: () => storedEmitHook,
          cache,
          settings,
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
          // "Test now": per-user limit on the platform rate limiter (one
          // atomic Postgres step, exact across pods), and satellite runs
          // routed by satellite-backend.
          testNow: {
            rateLimiter: createTestNowRateLimiter({ rateLimiter }),
            deps: {
              secrets: configSecrets,
              runOnSatellite: (input) =>
                env
                  .getExtensionPoint(satelliteCheckBridgeExtensionPoint)
                  .runTest(input),
              getOnlineSatelliteIds: async () => {
                const result = await satelliteClient.getOnlineSatelliteIds();
                return result.satelliteIds;
              },
            },
          },
          recomputeSystemRollupHealth: recomputeRollup,
        });
        // The platform notification defaults get / update procedures are
        // served by the platform.
        env.registerSettings({ definition: notificationDefaultsSettings });
        rpc.registerRouter({ router: healthCheckRouter, contract: healthCheckContract, legacyApi });

        // Contribute the satellite check bridge.
        const satelliteBridge = createSatelliteCheckBridge({
          service: wiredService,
          cache,
          catalogClient,
          reactToSatelliteRun,
          registry: healthCheckRegistry,
          collectorRegistry,
          secretDeps: { internalSecrets, secretResolver },
        });

        // Contribute live health state to the automation sensing layer.
        const automationHealthState = createAutomationHealthStateProvider({
          service: wiredService,
          maintenanceClient,
          logger,
        });

        // ─── Satellite check bridge ────────────────────────────────────────
        // satellite-backend OWNS the bridge contract (assignments out, results in,
        // config secrets on request); healthcheck supplies it so the satellite
        // platform never imports this domain plugin.
        env
          .getExtensionPoint(satelliteCheckBridgeExtensionPoint)
          .register(satelliteBridge);

        // ─── Automation health state ───────────────────────────────────────
        // automation-backend OWNS the sensing-layer health-state contract; healthcheck
        // supplies it (automation imports no health-check package).
        env
          .getExtensionPoint(automationHealthStateExtensionPoint)
          .register(automationHealthState);

        // Register command palette commands
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "create",
              label: "Create health check",
              subtitle: "Create a new health check configuration",
              icon: "HeartPulse",
              route:
                resolveRoute(healthcheckRoutes.routes.config) +
                "?action=create",
              gate: {
                any: [
                  { procedure: healthCheckContract.createConfiguration },
                  { procedure: healthCheckContract.createAndAssign },
                ],
              },
            },
            {
              id: "manage",
              label: "Manage health checks",
              subtitle: "Manage health check configurations",
              icon: "HeartPulse",
              shortcuts: ["meta+shift+h", "ctrl+shift+h"],
              route: resolveRoute(healthcheckRoutes.routes.config),
              gate: { procedure: healthCheckContract.updateConfiguration },
            },
          ],
        });

        logger.debug("✅ Health Check Backend initialized.");
        return {
          healthEntity,
          configSecrets,
          advisoryLock,
          signalService,
          cache,
          kindRegistry,
          wiredService,
          recomputeRollup,
          catalogClient,
        };
      },
      afterPluginsReady: async ({ clients: { satellite: satelliteClient },
        database,
        queueManager,
        logger,
        onHook,
        emitHook,
        healthCheckRegistry,
        collectorRegistry,
        initResult,
      }) => {
        const {
          healthEntity,
          configSecrets,
          advisoryLock,
          signalService,
          cache,
          kindRegistry,
          wiredService,
          recomputeRollup,
          catalogClient,
        } = initResult;
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const satelliteCheckBridge = env.getExtensionPoint(
          satelliteCheckBridgeExtensionPoint,
        );
        // Store emitHook for the queue worker (Closure-based Hook Getter pattern)
        storedEmitHook = emitHook;

        // Move any pre-channel inline secrets out of stored rows (idempotent,
        // advisory-locked, fail-open: a backfill failure must not block boot).
        // Runs HERE - after every plugin's init() - because strategies are
        // contributed by other plugins during their init (e.g. logstream's
        // health strategy), and only afterPluginsReady guarantees the registry
        // is complete; running in init raced contributor init order.
        await runUpgradeStep({
          name: "Moving inline secrets of health checks into the secret store",
          logger,
          run: () =>
            backfillConfigSecrets({
            db: database,
            registry: healthCheckRegistry,
            collectorRegistry,
            internalSecrets: configSecrets.internalSecrets,
            advisoryLock: advisoryLock,
            // Each rewritten row is announced in its own write transaction.
            emitHook,
            logger,
            }),
        });

        // Release candidates stored a record's id as its name in some problems.
        const problemHandle = getHealthProblemHandle();
        if (problemHandle) {
          await runUpgradeStep({
            name: "Naming records in health-check problems",
            logger,
            run: () =>
              repairHealthProblemNames({ db: database, handle: problemHandle, catalogClient }),
          });
        }

        // Before the schedule is reconciled: a check whose only satellite is gone
        // runs on the core again.
        await runUpgradeStep({
          name: "Removing deleted satellites from health checks",
          logger,
          run: async () => {
            const missing = await scrubMissingSatellites({
              service: wiredService,
              emitHook,
              readSatellites: async (satelliteIds) => {
                const { satellites } =
                  await satelliteClient.getSatelliteStrategyReadiness({ satelliteIds });
                return satellites;
              },
            });
            if (missing.length > 0) await cache.invalidateAllSystems();
          },
        });

        // No cross-pod status-cache broadcast: the status cache runs on the
        // platform CacheManager, so a distributed backend (Redis) makes every
        // eviction visible to all pods through the shared store. The prior
        // per-pod-cache + broadcast layer was removed in favor of that.

        // Converge the per-environment recurring job set (schedule desired
        // (config, system, env) jobs, cancel orphans incl. old-format ones):
        // once now, then every minute, and right after a change that affects
        // it. Registered HERE because only now every plugin's strategies are
        // in the registry (a push check must not be scheduled).
        const reconcileDeps = {
          db: database,
          queueManager,
          catalogClient,
          registry: healthCheckRegistry,
          advisoryLock,
        };
        const reconcile = ({ systemIds }: { systemIds?: readonly string[] }) =>
          reconcileHealthCheckJobs({ ...reconcileDeps, logger, ...(systemIds ? { systemIds } : {}) });
        env.registerJob(createReconcileJob(reconcileDeps));
        try {
          await reconcile({});
        } catch (error) {
          // The queue keeps the jobs it has; the periodic run converges them.
          logger.warn("Could not update the health check schedule at startup; retrying every minute", error);
        }
        const catalogChangeDeps = {
          reconcile,
          invalidateSystem: (systemId: string) => cache.invalidateSystem(systemId),
        };
        onHook({
          hook: coreHooks.resourceUpdated,
          listener: createSystemEnvironmentsChangedListener(catalogChangeDeps),
          options: { mode: "work-queue", workerGroup: "schedule-system-environments", staleAfterSeconds: "never" },
        });
        onHook({
          hook: coreHooks.resourceDeleted,
          listener: createEnvironmentDeletedListener(catalogChangeDeps),
          options: { mode: "work-queue", workerGroup: "schedule-environment-deleted", staleAfterSeconds: "never" },
        });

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
          // The write-path service (settings, catalog, secrets), like the RPCs.
          service: wiredService,
          queueManager,
          catalogClient,
          emitHook,
          afterAssignmentToggle: async ({ systemId }) => {
            await cache.invalidateSystem(systemId);
            await reconcileAfterChange({ ...reconcileDeps, logger, systemIds: [systemId] });
            try {
              await recomputeRollup(systemId);
            } catch (error) {
              logger.warn(`Could not update the health of system ${systemId}`, error);
            }
          },
        })) {
          automationActions.register(action);
        }

        // Phase 2: event-driven debounced system-rollup consumer. Under
        // per-environment jobs each run writes only its own env entity; this
        // subscribes to per-env `health` changes and debounces a recompute of
        // the bare `<systemId>` rollup entity (+ SYSTEM_STATUS_CHANGED). Needs
        // the cache/signal/lock resolved in init().
        await setupRollupConsumer({
          registerWorker: env.registerWorker,
          onEntityChanged: entityPoint.onEntityChanged,
          db: database,
          service,
          advisoryLock,
          signalService,
          cache,
          getHealthEntity: () => healthEntity,
          logger,
        });

        // A deleted system takes its health check associations with it.
        onCatalogResourceDeleted({
          onHook,
          resourceType: catalogResourceTypes.system,
          workerGroup: "system-cleanup",
          handler: async ({ id: systemId }) => {
            logger.debug(
              `Cleaning up health check associations for deleted system: ${systemId}`,
            );
            await removeSystemAndAnnounce({ service, emitHook, systemId });
            await cache.invalidateSystem(systemId);
          },
        });

        // Push fresh assignments to connected satellites whenever they change.
        onHook({
          hook: healthCheckHooks.assignmentChanged,
          listener: async () => {
            await satelliteCheckBridge.notifyAssignmentsChanged();
          },
          options: { mode: "broadcast" },
        });
        const satelliteAssignmentsChanged = createSatelliteAssignmentsChangedListener({
          notifyAssignmentsChanged: () => satelliteCheckBridge.notifyAssignmentsChanged(),
        });
        for (const hook of [coreHooks.resourceUpdated, coreHooks.resourceDeleted]) {
          onHook({ hook, listener: satelliteAssignmentsChanged, options: { mode: "broadcast" } });
        }

        // Subscribe to satellite deletion to scrub satellite IDs from associations
        onHook({
          hook: satelliteHooks.satelliteRemoved,
          listener: async (payload) => {
            logger.debug(
              `Scrubbing satellite ${payload.satelliteId} from health check associations`,
            );
            await scrubSatelliteAndAnnounce({
              service,
              emitHook,
              satelliteId: payload.satelliteId,
            });
            // Satellite removal can change the includedness of many systems'
            // checks; invalidate everything since we don't know which.
            await cache.invalidateAllSystems();
          },
          options: { mode: "work-queue", workerGroup: "satellite-cleanup", staleAfterSeconds: "never" },
        });

        logger.debug("✅ Health Check Backend afterPluginsReady complete.");
      },
    });
  },
});

// Re-export the config-secrets channel so satellite-backend can resolve a
// satellite's assignment config secrets just-in-time (the same walk +
// marker/reference semantics the core executor uses).
export {
  collectConfigSecretValues,
  type HealthCheckSecretsDeps,
} from "./config-secrets";

export { type HealthEntityState } from "./health-entity";
