import { legacyApi } from "./legacy-api";
import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import { problemMuteSourceExtensionPoint } from "@checkstack/problems-backend-api";
import { wireMaintenanceProblems, withMuteEnded } from "./problems";
import { defineDashboardWidgetSpec } from "@checkstack/dashboards-common";
import {
  dashboardBlockExtensionPoint,
} from "@checkstack/dashboards-backend-api";
import {
  upcomingMaintenanceWidgetReader,
} from "./dashboard-snapshot-readers";
import {
  systemHubExtensionPoint,
} from "@checkstack/catalog-backend-api";
import { createResourceDeletedListener } from "./resource-deleted-listener";
import { createSystemDeletedCleanup } from "./system-deleted-cleanup";
import {
  createMaintenanceHubContributor,
  relaySystemSituationChanges,
} from "./system-hub";
import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  maintenanceResource,
  maintenanceInternalRule,
  maintenanceCapabilities,
  maintenanceAccess,
  pluginMetadata,
  maintenanceContract,
  maintenanceRoutes,
  MaintenanceApi,
  maintenanceTarget,
  maintenanceAlertType,
  MAINTENANCE_UPDATED,
} from "@checkstack/maintenance-common";

import {
  coreHooks,
  createBackendPlugin,
  coreServices,
  containsPattern,
} from "@checkstack/backend-api";
import { statusWidgetTypeExtensionPoint } from "@checkstack/status-page-backend-api";
import { registerMaintenanceStatusWidgets } from "./status-page-widget";
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";
import { registerMaintenanceEmbedWidgets } from "./embed-widget";
import { inArray, ilike } from "drizzle-orm";
import {
  createSystemAccessResolver,
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  triageTasksExtensionPoint,
  triageTimelineExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
import { createMaintenanceTimelineProvider } from "./triage-timeline";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint, automationOutcomeExtensionPoint, automationTemplateExtensionPoint, automationTriggerExtensionPoint, entityExtensionPoint, type EntityHandle } from "@checkstack/automation-backend-api";
import { maintenanceAutomationTemplates } from "./automation-templates";
import { registerMaintenanceOutcomes } from "./automation-outcomes";
import {
  NotificationApi,
} from "@checkstack/notification-common";
import { MaintenanceService } from "./service";
import {
  createMaintenanceTaskSource,
  createMaintenanceTriageSource,
} from "./triage-source";
import { createRouter } from "./router";
import {
  CatalogApi,
  catalogSystemResource,
} from "@checkstack/catalog-common";
import { AuthApi } from "@checkstack/auth-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { resolveRoute } from "@checkstack/common";
import { createMaintenanceCache } from "./cache";
import {
  createMaintenanceActions,
  maintenanceArtifactType,
  clearedWindowsArtifactType,
  maintenanceTriggers,
  maintenanceWindowTriggers,
} from "./automations";
import {
  createMaintenanceEntityRead,
  maintenanceChangeToPayload,
  maintenanceEntity,
  type MaintenanceEntityState,
} from "./entity";
import { statusTransitionJob } from "./jobs";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { maintenanceTourContribution } from "@checkstack/maintenance-common";

// =============================================================================
// Plugin Definition
// =============================================================================

type AutomationWriteFollowUp = NonNullable<
  Parameters<typeof createMaintenanceActions>[0]["onChanged"]
>;

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerAccessRules([maintenanceInternalRule]);
    // Team access inheritance: a maintenance follows the system(s) it is
    // attached to. Operational: a Responder (or higher) on ANY attached
    // system may read, post updates to, close and link it; scheduling,
    // editing and deleting need the Editor role on any attached system; a
    // maintenance attached only to private systems is hidden from a global
    // reader without a team role.
    const maintenanceRegistration = env.registerResource({
      resource: maintenanceResource,
      inherits: { parent: catalogSystemResource, kind: "operational" },
    });
    env.registerCapabilities(Object.values(maintenanceCapabilities));
    env.registerInit({
      clients: { auth: AuthApi, catalog: CatalogApi, notification: NotificationApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
      },
      init: async ({ clients: { catalog: catalogClient, notification: notificationClient, auth: authClient },
        logger,
        database,
        rpc,
        rpcClient,
        signalService: rawSignalService,
        cacheManager,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(maintenanceTourContribution);
        // Ready-made automations for the template gallery.
        for (const template of maintenanceAutomationTemplates) {
          env.getExtensionPoint(automationTemplateExtensionPoint).register(template);
        }
        // Describe this plugin's dashboard building blocks to AI agents.
        env.getExtensionPoint(dashboardBlockExtensionPoint).register({
          kind: "widget",
          ...defineDashboardWidgetSpec({
            pluginMetadata,
            // Qualified by the helper: `maintenance.dashboard.upcoming`.
            id: "dashboard.upcoming",
            title: "Upcoming maintenance",
            description:
              "Scheduled maintenance windows coming up. Renders nothing when none are scheduled.",
            defaultSize: { w: 24, h: 6 },
          }),
          // ... and let a dashboard wall link show it (server-side snapshots).
          snapshot: upcomingMaintenanceWidgetReader,
        });

        // Status-page "Scheduled maintenance" widget, owned by maintenance-backend.
        // Buffered behind the status-page extension point — status-page never
        // depends on maintenance.
        registerMaintenanceStatusWidgets(
          env.getExtensionPoint(statusWidgetTypeExtensionPoint),
        );
        registerMaintenanceEmbedWidgets(env.getExtensionPoint(widgetExtensionPoint));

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

        const artifactTypes = env.getExtensionPoint(
          automationArtifactTypeExtensionPoint,
        );
        artifactTypes.register(maintenanceArtifactType);
        artifactTypes.register(clearedWindowsArtifactType);

        // Hook-backed window triggers (`maintenance.window_started|ended`).
        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );
        for (const trigger of maintenanceWindowTriggers) {
          automationTriggers.register(trigger);
        }

        // Make maintenance windows followable and declare the maintenance
        // alert type (the platform persists both once every plugin is ready).
        // Followers of a system or group are covered through the affected
        // systems passed as parents with each notification.
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(maintenanceTarget);
        follows.registerAlertType(maintenanceAlertType);

        logger.debug("🔧 Initializing Maintenance Backend...");

        // Every MAINTENANCE_UPDATED broadcast (including the automatic
        // start/complete transitions, which go through the router) also tells
        // triage its maintenance issues may have changed.
        const triageNotifier = createTriageChangeNotifier();
        const triageSignals = withTriageNotify({
          signalService: rawSignalService,
          signals: [MAINTENANCE_UPDATED],
          notifier: triageNotifier,
        });

        const maintenanceClient = rpcClient.forPlugin(MaintenanceApi);

        const typedDb = database as SafeDatabase<typeof schema>;

        const maintenanceService = new MaintenanceService(typedDb);

        // Problems: suppressing windows are a mute source. Every
        // MAINTENANCE_UPDATED broadcast (sent after the write committed) asks
        // the window's mute again. See ./problems.ts.
        const signalService = withMuteEnded({
          signalService: triageSignals,
          mute: wireMaintenanceProblems({
            muteSources: env.getExtensionPoint(problemMuteSourceExtensionPoint),
            service: maintenanceService,
          }),
          logger,
        });
        const maintenanceEntityHandle: EntityHandle<MaintenanceEntityState> =
          entity.defineEntity({
            ...maintenanceEntity,
            read: (ids) => createMaintenanceEntityRead(maintenanceService)(ids),
            triggers: maintenanceTriggers,
            toPayload: maintenanceChangeToPayload,
          });


        // Outcome triggers / conditions over the `maintenance` entity
        // ("Maintenance starts", "System is in maintenance", ...).
        registerMaintenanceOutcomes({
          outcomes: env.getExtensionPoint(automationOutcomeExtensionPoint),
          deps: {
            listInProgressMaintenanceIdsForSystems: (systemIds) =>
              maintenanceService.listInProgressMaintenanceIdsForSystems(systemIds),
            statusSince: ({ maintenanceId }) =>
              maintenanceEntityHandle.inStateSince({ id: maintenanceId, field: "status" }),
          },
        });

        // Resolve/search maintenances by title for cross-plugin grant display
        // (e.g. Teams admin UI rendering maintenance.maintenance:<id> grants).
        maintenanceRegistration.provide({
          resolver: {
            resolve: async ({ ids }) => {
              if (ids.length === 0) return new Map();
              const rows = await typedDb
                .select({ id: schema.maintenances.id, title: schema.maintenances.title })
                .from(schema.maintenances)
                .where(inArray(schema.maintenances.id, ids));
              return new Map(rows.map((r) => [r.id, { id: r.id, name: r.title }]));
            },
            search: async ({ query, limit }) => {
              const rows = await typedDb
                .select({ id: schema.maintenances.id, title: schema.maintenances.title })
                .from(schema.maintenances)
                .where(ilike(schema.maintenances.title, containsPattern(query)))
                .limit(limit);
              return { items: rows.map((r) => ({ id: r.id, name: r.title })) };
            },
          },
          links: {
            parentsOf: ({ childIds }) =>
              maintenanceService.listSystemIdsByMaintenance(childIds),
            childrenOf: ({ parentIds }) =>
              maintenanceService.listMaintenanceIdsBySystems(parentIds),
          },
        });

        const cache = createMaintenanceCache({
          cacheManager,
          logger,
          onLinksChanged: () => maintenanceRegistration.linksChanged(),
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
        rpc.registerRouter({ router, contract: maintenanceContract, legacyApi });

        const hubSignals = relaySystemSituationChanges(signalService);
        const onAutomationWrite: AutomationWriteFollowUp = async (change) => {
          // Same invariant as the router: write -> invalidate -> signal.
          await cache.invalidateForMutation(change);
          await hubSignals.broadcast({
            signal: MAINTENANCE_UPDATED,
            payload: change,
          });
        };

        // A deleted catalog system leaves no dangling target on any window
        // (the junction has no FK into the catalog schema). Cleaned up by the
        // durable `catalog.system.deleted` hook, subscribed in
        // afterPluginsReady (work-queue = once per cluster, retried).
        const onSystemDeleted = createSystemDeletedCleanup({
          service: maintenanceService,
          onWindowChanged: onAutomationWrite,
        });

        // Contribute in-progress maintenance windows to triage (Home + the AI
        // `system.issues` tool). Read GLOBALLY from the shared maintenance
        // tables with the SAME deriver the dashboard filler uses; triage gates
        // them on `maintenance.read` and marks the system's failing checks as
        // expected during the window.
        env.getExtensionPoint(triageIssuesExtensionPoint).register(
          createMaintenanceTriageSource({
            service: maintenanceService,
            notifier: triageNotifier,
          }),
        );
        // The wall screen: hatched buckets and "Maintenance in 2 h".
        env.getExtensionPoint(triageTimelineExtensionPoint).register(
          createMaintenanceTimelineProvider({ service: maintenanceService }),
        );
        // "My tasks": windows starting within 24 h, for their managers.
        env.getExtensionPoint(triageTasksExtensionPoint).register(
          createMaintenanceTaskSource({
            service: maintenanceService,
            resolver: createSystemAccessResolver(rpcClient),
          }),
        );

        // System hub: scheduled/running windows + maintenance activity for
        // one system, through the same cached per-system read as the API.
        env.getExtensionPoint(systemHubExtensionPoint).register(
          createMaintenanceHubContributor({
            db: typedDb,
            getMaintenancesForSystem: (systemId) =>
              cache.wrapSystem(systemId, () =>
                maintenanceService.getMaintenancesForSystem(systemId),
              ),
          }),
        );

        // Register "Schedule maintenance" command in the command palette
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "create",
              title: "Schedule maintenance",
              subtitle: "Plan a maintenance window",
              iconName: "Wrench",
              route: resolveRoute(maintenanceRoutes.routes.create),
              requiredAccessRules: [maintenanceAccess.maintenance.manage],
              // Team-scoped: a team that may create/manage maintenances sees this
              // even without the global rule (see command-common filterByAccessRules).
              manageCapability: { objectType: maintenanceResource.type },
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
              manageCapability: { objectType: maintenanceResource.type },
            },
          ],
        });

        logger.debug("✅ Maintenance Backend initialized.");
        return {
          maintenanceEntityHandle,
          maintenanceService,
          maintenanceClient,
          onAutomationWrite,
          onSystemDeleted,
        };
      },
      afterPluginsReady: async ({ logger, initResult, onHook, emitHook }) => {
        const {
          maintenanceEntityHandle,
          maintenanceService,
          maintenanceClient,
          onAutomationWrite,
          onSystemDeleted,
        } = initResult;

        // From here on every committed write announces its lifecycle event and
        // window moments (see MaintenanceService.attachHooks).
        maintenanceService.attachHooks({ emitHook, logger });

        onHook({
          hook: coreHooks.resourceDeleted,
          listener: createResourceDeletedListener({ onSystemDeleted, logger }),
          options: {
            mode: "work-queue",
            workerGroup: "maintenance-system-cleanup",
          },
        });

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
          automationActions.register(action);
        }

        // Starts and completes maintenance windows at their scheduled time.
        env.registerJob({
          ...statusTransitionJob,
          run: async () => {
            // Get maintenances that need to start
            const toStart = await maintenanceService.getMaintenancesToStart();
            for (const maintenance of toStart) {
              try {
                // Call addUpdate via RPC - this handles hooks, signals, and notifications
                const startedUpdate = await maintenanceClient.addUpdate({
                  maintenanceId: maintenance.id,
                  message: "Maintenance started automatically",
                  statusChange: "in_progress",
                });
                // Stamp the entry with the window's start, not the (late) job time.
                await maintenanceService.restampAutomaticUpdate({
                  updateId: startedUpdate.id,
                  maintenanceId: maintenance.id,
                  at: new Date(maintenance.startAt),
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
                const completedUpdate = await maintenanceClient.addUpdate({
                  maintenanceId: maintenance.id,
                  message: "Maintenance completed automatically",
                  statusChange: "completed",
                });
                // Stamp the entry with the window's end, not the (late) job time.
                await maintenanceService.restampAutomaticUpdate({
                  updateId: completedUpdate.id,
                  maintenanceId: maintenance.id,
                  at: new Date(maintenance.endAt),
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
        });

      },
    });
  },
});
