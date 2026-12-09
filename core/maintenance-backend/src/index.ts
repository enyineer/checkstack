import {
  dashboardBuildingBlocksExtensionPoint,
  dashboardWidgetSnapshotExtensionPoint,
} from "@checkstack/dashboards-backend";
import { upcomingMaintenanceWidgetReader } from "./dashboard-snapshot-readers";
import { systemHubExtensionPoint } from "@checkstack/catalog-backend";
import {
  createMaintenanceHubContributor,
  relaySystemSituationChanges,
} from "./system-hub";
import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  maintenanceAccessRules,
  maintenanceCapabilities,
  maintenanceAccess,
  maintenanceResourceTypes,
  pluginMetadata,
  maintenanceContract,
  maintenanceRoutes,
  MaintenanceApi,
  maintenanceSystemSubscription,
  maintenanceGroupSubscription,
  MAINTENANCE_UPDATED,
} from "@checkstack/maintenance-common";

import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { statusWidgetTypeExtensionPoint } from "@checkstack/status-page-backend";
import { registerMaintenanceStatusWidgets } from "./status-page-widget";
import { inArray, ilike } from "drizzle-orm";
import { aiToolExtensionPoint } from "@checkstack/ai-backend";
import {
  createSystemAccessResolver,
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  triageTasksExtensionPoint,
  triageTimelineExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend";
import { createMaintenanceTimelineProvider } from "./triage-timeline";
import { buildMaintenanceAiTools } from "./ai/register-ai-tools";
import {
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
  automationTriggerExtensionPoint,
  entityExtensionPoint,
  type EntityHandle,
} from "@checkstack/automation-backend";
import {
  NotificationApi,
  specToRegistration,
} from "@checkstack/notification-common";
import { MaintenanceService } from "./service";
import {
  createMaintenanceTaskSource,
  createMaintenanceTriageSource,
} from "./triage-source";
import { createRouter } from "./router";
import { CatalogApi } from "@checkstack/catalog-common";
import { AuthApi } from "@checkstack/auth-common";
import { registerSearchProvider } from "@checkstack/command-backend";
import {
  qualifyAccessRuleId,
  resolveRoute,
  type InferClient,
} from "@checkstack/common";
import { createMaintenanceCache } from "./cache";
import {
  createMaintenanceActions,
  maintenanceArtifactType,
  maintenanceTriggers,
} from "./automations";
import {
  MAINTENANCE_ENTITY_KIND,
  createMaintenanceEntityRead,
  deriveMaintenanceEvents,
  maintenanceChangeToPayload,
  maintenanceEntityStateSchema,
  type MaintenanceEntityState,
} from "./entity";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { maintenanceTourContribution } from "@checkstack/maintenance-common";

// Queue and job constants
const STATUS_TRANSITION_QUEUE = "maintenance-status-transitions";
const STATUS_TRANSITION_JOB_ID = "maintenance-status-transition-check";
const WORKER_GROUP = "maintenance-status-worker";

// =============================================================================
// Plugin Definition
// =============================================================================

type AutomationWriteFollowUp = NonNullable<
  Parameters<typeof createMaintenanceActions>[0]["onChanged"]
>;
const noopAutomationWrite: AutomationWriteFollowUp = async () => {};

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Welcome-tour chapters (shown in the UI and listed by the assistant).
    env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(maintenanceTourContribution);
    // Describe this plugin's dashboard building blocks to AI agents.
    const dashboardBlocks = env.getExtensionPoint(dashboardBuildingBlocksExtensionPoint);
    dashboardBlocks.registerWidget(
      {
        widgetId: "maintenance.dashboard.upcoming",
        title: "Upcoming maintenance",
        description:
          "Scheduled maintenance windows coming up. Renders nothing when none are scheduled.",
        defaultSize: { w: 24, h: 6 },
      },
      pluginMetadata,
    );
    // ... and let a dashboard wall link show it (server-side snapshots).
    env
      .getExtensionPoint(dashboardWidgetSnapshotExtensionPoint)
      .registerWidgetSnapshotReader(upcomingMaintenanceWidgetReader, pluginMetadata);

    env.registerAccessRules(maintenanceAccessRules);
    env.registerCapabilities(Object.values(maintenanceCapabilities));
    env.registerSubscriptionSpecs([
      maintenanceSystemSubscription,
      maintenanceGroupSubscription,
    ]);

    // Status-page "Scheduled maintenance" widget, owned by maintenance-backend.
    // Buffered behind the status-page extension point — status-page never
    // depends on maintenance.
    registerMaintenanceStatusWidgets(
      env.getExtensionPoint(statusWidgetTypeExtensionPoint),
    );

    // ─── Automation Platform: entity + artifact type ───────────────────
    // Buffered behind the extension point until automation-backend's
    // register() runs. Actions are wired in afterPluginsReady so the entity
    // handle is available on the service — see below.
    //
    // Reactive entity (reactive automation engine §10.2): the
    // `maintenance.created` / `maintenance.updated` trigger events are now
    // DERIVED from `maintenance` entity changes. The triggers stay registered
    // (ENTITY-DRIVEN, no hook) so they remain in the editor's trigger catalog +
    // payload-introspectable; a `toPayload` mapper makes the runtime
    // `trigger.payload` match their `payloadSchema` (mirroring incident /
    // catalog / dependency / healthcheck).
    //
    // PLUGIN-BACKED (Model B): the `maintenances` + `maintenance_systems`
    // tables ARE the current-state storage. `read` routes straight to the
    // service's batched authoritative read — no framework `entity_state` row,
    // so no `indexes` (those only apply to store-backed kinds). The `read`
    // closure resolves the service set by init() (mutations only happen from
    // init onward).
    const entity = env.getExtensionPoint(entityExtensionPoint);

    // The maintenance service is created in init() (it needs the resolved
    // database), but the PLUGIN-BACKED entity `read` accessor must be supplied
    // at `defineEntity` time in register(). This holder bridges the two: the
    // `read` closure resolves the service lazily, and init() sets it before
    // any mutation runs (the registry only mutates from init() onward).
    let maintenanceServiceRef: MaintenanceService | undefined;

    const maintenanceEntityHandle: EntityHandle<MaintenanceEntityState> =
      entity.defineEntity<MaintenanceEntityState>({
        kind: MAINTENANCE_ENTITY_KIND,
        state: maintenanceEntityStateSchema,
        read: (ids) => {
          const svc = maintenanceServiceRef;
          if (!svc) {
            throw new Error(
              "maintenance entity read before init: service not yet resolved",
            );
          }
          return createMaintenanceEntityRead(svc)(ids);
        },
      });
    entity.registerChangeDeriver({
      kind: MAINTENANCE_ENTITY_KIND,
      derive: deriveMaintenanceEvents,
      toPayload: maintenanceChangeToPayload,
    });
    const automationTriggers = env.getExtensionPoint(
      automationTriggerExtensionPoint,
    );
    for (const trigger of maintenanceTriggers) {
      automationTriggers.registerTrigger(trigger, pluginMetadata);
    }
    env
      .getExtensionPoint(automationArtifactTypeExtensionPoint)
      .registerArtifactType(maintenanceArtifactType, pluginMetadata);

    // Store service reference for afterPluginsReady
    let maintenanceService: MaintenanceService;
    // Follow-ups of a write that bypassed the router (automation actions):
    // cache invalidation + the maintenance.updated signal (which also
    // re-announces the hub situation and notifies triage). Set in init().
    let onAutomationWrite: AutomationWriteFollowUp = noopAutomationWrite;
    // Store clients for afterPluginsReady
    let catalogClient: InferClient<typeof CatalogApi>;
    let maintenanceClient: InferClient<typeof MaintenanceApi>;
    let notificationClient: InferClient<typeof NotificationApi>;

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        signalService: coreServices.signalService,
        queueManager: coreServices.queueManager,
        cacheManager: coreServices.cacheManager,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
      },
      init: async ({
        logger,
        database,
        rpc,
        rpcClient,
        signalService: rawSignalService,
        cacheManager,
        resourceResolverRegistry,
      }) => {
        logger.debug("🔧 Initializing Maintenance Backend...");

        // Every MAINTENANCE_UPDATED broadcast (including the automatic
        // start/complete transitions, which go through the router) also tells
        // triage its maintenance issues may have changed.
        const triageNotifier = createTriageChangeNotifier();
        const signalService = withTriageNotify({
          signalService: rawSignalService,
          signals: [MAINTENANCE_UPDATED],
          notifier: triageNotifier,
        });

        catalogClient = rpcClient.forPlugin(CatalogApi);
        maintenanceClient = rpcClient.forPlugin(MaintenanceApi);
        notificationClient = rpcClient.forPlugin(NotificationApi);
        const authClient = rpcClient.forPlugin(AuthApi);

        const typedDb = database as SafeDatabase<typeof schema>;

        maintenanceService = new MaintenanceService(typedDb);
        // Publish the service for the PLUGIN-BACKED entity `read` accessor
        // (defined in register()). Mutations only run from here onward.
        maintenanceServiceRef = maintenanceService;

        // Resolve/search maintenances by title for cross-plugin grant display
        // (e.g. Teams admin UI rendering maintenance.maintenance:<id> grants).
        resourceResolverRegistry.register("maintenance.maintenance", {
          readAccessRuleId: qualifyAccessRuleId(
            pluginMetadata,
            maintenanceAccess.maintenance.read,
          ),
          resolveNames: async (ids) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({ id: schema.maintenances.id, title: schema.maintenances.title })
              .from(schema.maintenances)
              .where(inArray(schema.maintenances.id, ids));
            return new Map(rows.map((r) => [r.id, r.title]));
          },
          search: async (query, limit) => {
            const rows = await typedDb
              .select({ id: schema.maintenances.id, title: schema.maintenances.title })
              .from(schema.maintenances)
              .where(ilike(schema.maintenances.title, `%${query}%`))
              .limit(limit);
            return rows.map((r) => ({ id: r.id, name: r.title }));
          },
        });
        // Team access inheritance: a maintenance follows the system(s) it is
        // attached to. Operational: a Responder (or higher) on ANY attached
        // system may read, post updates to, close and link it; scheduling,
        // editing and deleting need the Editor role on any attached system; a
        // maintenance attached only to private systems is hidden from a global
        // reader without a team role.
        resourceResolverRegistry.inheritance.register({
          childType: maintenanceResourceTypes.maintenance,
          parentType: "catalog.system",
          kind: "operational",
          parentsOf: ({ childIds }) =>
            maintenanceService.listSystemIdsByMaintenance(childIds),
          childrenOf: ({ parentIds }) =>
            maintenanceService.listMaintenanceIdsBySystems(parentIds),
        });

        const cache = createMaintenanceCache({
          cacheManager,
          logger,
          onLinksChanged: () =>
            resourceResolverRegistry.inheritance.linksChanged({
              childType: maintenanceResourceTypes.maintenance,
            }),
        });
        const router = createRouter({
          service: maintenanceService,
          // Every maintenance.updated broadcast also re-announces the system
          // hub situation of the affected systems (see system-hub.ts).
          signalService: relaySystemSituationChanges(signalService),
          catalogClient,
          notificationClient,
          authClient,
          logger,
          cache,
          entityHandle: maintenanceEntityHandle,
        });
        rpc.registerRouter(router, maintenanceContract);

        const hubSignals = relaySystemSituationChanges(signalService);
        onAutomationWrite = async (change) => {
          // Same invariant as the router: write -> invalidate -> signal.
          await cache.invalidateForMutation(change);
          await hubSignals.broadcast(MAINTENANCE_UPDATED, change);
        };

        // Register this plugin's AI tools (create/update/delete/addUpdate/
        // close/addLink/removeLink) into the AI registry via the extension
        // point - owned here, not in ai-backend.
        const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
        for (const tool of buildMaintenanceAiTools()) {
          aiToolExt.registerTool(tool, pluginMetadata);
        }

        // Contribute in-progress maintenance windows to triage (Home + the AI
        // `system.issues` tool). Read GLOBALLY from the shared maintenance
        // tables with the SAME deriver the dashboard filler uses; triage gates
        // them on `maintenance.read` and marks the system's failing checks as
        // expected during the window.
        env.getExtensionPoint(triageIssuesExtensionPoint).contribute(
          createMaintenanceTriageSource({
            service: maintenanceService,
            notifier: triageNotifier,
          }),
          pluginMetadata,
        );
        // The wall screen: hatched buckets and "Maintenance in 2 h".
        env.getExtensionPoint(triageTimelineExtensionPoint).contribute(
          createMaintenanceTimelineProvider({ service: maintenanceService }),
          pluginMetadata,
        );
        // "My tasks": windows starting within 24 h, for their managers.
        env.getExtensionPoint(triageTasksExtensionPoint).contribute(
          createMaintenanceTaskSource({
            service: maintenanceService,
            resolver: createSystemAccessResolver(rpcClient),
          }),
          pluginMetadata,
        );

        // System hub: scheduled/running windows + maintenance activity for
        // one system, through the same cached per-system read as the API.
        env.getExtensionPoint(systemHubExtensionPoint).contribute(
          createMaintenanceHubContributor({
            db: typedDb,
            getMaintenancesForSystem: (systemId) =>
              cache.wrapSystem(systemId, () =>
                maintenanceService.getMaintenancesForSystem(systemId),
              ),
          }),
          pluginMetadata,
        );

        // Register "Create maintenance" command in the command palette
        registerSearchProvider({
          pluginMetadata,
          commands: [
            {
              id: "create",
              title: "Create maintenance",
              subtitle: "Schedule a maintenance window",
              iconName: "Wrench",
              route:
                resolveRoute(maintenanceRoutes.routes.overview) +
                "?action=create",
              requiredAccessRules: [maintenanceAccess.maintenance.manage],
              // Team-scoped: a team that may create/manage maintenances sees this
              // even without the global rule (see command-common filterByAccessRules).
              manageCapability: { objectType: maintenanceResourceTypes.maintenance },
            },
            {
              id: "manage",
              title: "Manage maintenance",
              subtitle: "Manage maintenance windows",
              iconName: "Wrench",
              shortcuts: ["meta+shift+m", "ctrl+shift+m"],
              route: resolveRoute(maintenanceRoutes.routes.overview),
              requiredAccessRules: [maintenanceAccess.maintenance.manage],
              // Team-scoped: a team that may create/manage maintenances sees this
              // even without the global rule (see command-common filterByAccessRules).
              manageCapability: { objectType: maintenanceResourceTypes.maintenance },
            },
          ],
        });

        logger.debug("✅ Maintenance Backend initialized.");
      },
      afterPluginsReady: async ({ queueManager, logger }) => {
        // Register automation actions. Mutation actions mirror window state
        // through the `maintenance` entity handle (created in init) rather
        // than emitting the removed hooks.
        const automationActions = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        for (const action of createMaintenanceActions({
          service: maintenanceService,
          entityHandle: maintenanceEntityHandle,
          onChanged: (change) => onAutomationWrite(change),
        })) {
          automationActions.registerAction(action, pluginMetadata);
        }

        // Notification subscription specs. Per-resource group lifecycle
        // is platform-managed by notification-backend — maintenance just
        // declares the specs.
        await Promise.all([
          notificationClient.registerSubscriptionSpec(
            specToRegistration(maintenanceSystemSubscription),
          ),
          notificationClient.registerSubscriptionSpec(
            specToRegistration(maintenanceGroupSubscription),
          ),
        ]);

        // Schedule the recurring status transition check job
        const queue = queueManager.getQueue<Record<string, never>>(
          STATUS_TRANSITION_QUEUE,
        );

        // Subscribe to process status transition check jobs
        await queue.consume(
          async () => {
            logger.debug("⏰ Checking maintenance status transitions...");

            // Get maintenances that need to start
            const toStart = await maintenanceService.getMaintenancesToStart();
            for (const maintenance of toStart) {
              try {
                // Call addUpdate via RPC - this handles hooks, signals, and notifications
                await maintenanceClient.addUpdate({
                  maintenanceId: maintenance.id,
                  message: "Maintenance started automatically",
                  statusChange: "in_progress",
                });
                logger.info(
                  `Maintenance "${maintenance.title}" transitioned to in_progress`,
                );
              } catch (error) {
                logger.error(
                  `Failed to transition maintenance ${maintenance.id}:`,
                  error,
                );
              }
            }

            // Get maintenances that need to complete
            const toComplete =
              await maintenanceService.getMaintenancesToComplete();
            for (const maintenance of toComplete) {
              try {
                // Call addUpdate via RPC - this handles hooks, signals, and notifications
                await maintenanceClient.addUpdate({
                  maintenanceId: maintenance.id,
                  message: "Maintenance completed automatically",
                  statusChange: "completed",
                });
                logger.info(
                  `Maintenance "${maintenance.title}" transitioned to completed`,
                );
              } catch (error) {
                logger.error(
                  `Failed to transition maintenance ${maintenance.id}:`,
                  error,
                );
              }
            }

            if (toStart.length > 0 || toComplete.length > 0) {
              logger.debug(
                `Status transitions: ${toStart.length} started, ${toComplete.length} completed`,
              );
            }
          },
          {
            consumerGroup: WORKER_GROUP,
            maxRetries: 0, // Status checks should not retry
          },
        );

        // Schedule to run every minute at second 0 (cron-based for precise timing)
        await queue.scheduleRecurring(
          {}, // Empty payload - the job just triggers a check
          {
            jobId: STATUS_TRANSITION_JOB_ID,
            cronPattern: "* * * * *", // Every minute at :00 seconds
          },
        );

        logger.debug("✅ Maintenance status transition job scheduled.");
      },
    });
  },
});
