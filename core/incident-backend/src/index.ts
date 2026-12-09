import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend";
import { incidentsOpenedCounter } from "./usage-counter";
import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import { inArray, ilike } from "drizzle-orm";
import { aiToolExtensionPoint } from "@checkstack/ai-backend";
import {
  createSystemAccessResolver,
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  triageTasksExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend";
import {
  incidentAccessRules,
  incidentCapabilities,
  incidentAccess,
  incidentResourceTypes,
  pluginMetadata,
  incidentContract,
  incidentRoutes,
  incidentSystemSubscription,
  incidentGroupSubscription,
  INCIDENT_UPDATED,
} from "@checkstack/incident-common";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { statusWidgetTypeExtensionPoint } from "@checkstack/status-page-backend";
import { registerIncidentStatusWidgets } from "./status-page-widget";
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
import { IncidentService } from "./service";
import { createRouter } from "./router";
import { CatalogApi } from "@checkstack/catalog-common";
import { AuthApi } from "@checkstack/auth-common";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
  systemHubExtensionPoint,
} from "@checkstack/catalog-backend";
import { createIncidentHubContributor } from "./system-hub";
import {
  INCIDENT_ENTITY_KIND,
  IncidentEntityStateSchema,
  createIncidentEntityRead,
  deriveIncidentTriggerEvents,
  incidentChangeToPayload,
  type IncidentEntityState,
} from "./incident-entity";
import { registerSearchProvider } from "@checkstack/command-backend";
import { qualifyAccessRuleId, resolveRoute } from "@checkstack/common";
import { createIncidentCache } from "./cache";
import {
  createIncidentActions,
  incidentArtifactType,
  incidentTriggers,
} from "./automations";
import { buildIncidentAiTools } from "./ai/register-ai-tools";
import {
  createIncidentTaskSource,
  createIncidentTriageSource,
} from "./triage-source";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { incidentTourContribution } from "@checkstack/incident-common";

// =============================================================================
// Plugin Definition
// =============================================================================

// Reactive `incident` entity handle (§10.1). Defined in register(); mutated
// from the router onward.
let incidentEntity: EntityHandle<IncidentEntityState> | undefined;

// The incident service is created in init() (it needs the resolved database),
// but the PLUGIN-BACKED entity `read` accessor must be supplied at
// `defineEntity` time in register(). This holder bridges the two: the `read`
// closure resolves the service lazily, and init() sets it before any mutation
// runs (the registry only mutates from init() onward).
let incidentServiceRef: IncidentService | undefined;

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Welcome-tour chapters (shown in the UI and listed by the assistant).
    env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(incidentTourContribution);
    // Opt-in anonymous usage reporting (see usage-reporting-backend).
    incidentsOpenedCounter.current = env
      .getExtensionPoint(usageMetricsExtensionPoint)
      .registerFeatureCounter({ name: "incidents_opened" }, pluginMetadata);

    env.registerAccessRules(incidentAccessRules);
    env.registerCapabilities(Object.values(incidentCapabilities));
    env.registerSubscriptionSpecs([
      incidentSystemSubscription,
      incidentGroupSubscription,
    ]);

    // Status-page "Incidents" widget, owned by incident-backend (it owns
    // incidents + their public-safe projection). Buffered behind the
    // status-page extension point — status-page never depends on incident.
    registerIncidentStatusWidgets(
      env.getExtensionPoint(statusWidgetTypeExtensionPoint),
    );

    // Register triggers — buffered until the automation plugin's
    // `register()` runs and the extension point resolves. Triggers expose
    // `contextKey` so wait_for_trigger can match resume events back to the
    // originating incident.
    const automationTriggers = env.getExtensionPoint(
      automationTriggerExtensionPoint,
    );
    for (const trigger of incidentTriggers) {
      automationTriggers.registerTrigger(trigger, pluginMetadata);
    }

    // ─── Reactive `incident` entity (§10.1) ────────────────────────────
    // PLUGIN-BACKED (Model B): the `incidents` + `incident_systems` tables ARE
    // the current-state storage. `read` routes straight to the service's
    // batched authoritative read — no framework `entity_state` row, so no
    // `indexes` (those only apply to store-backed kinds). The `read` closure
    // resolves the service set by init() (mutations only happen from init on).
    const entityPoint = env.getExtensionPoint(entityExtensionPoint);
    incidentEntity = entityPoint.defineEntity<IncidentEntityState>({
      kind: INCIDENT_ENTITY_KIND,
      state: IncidentEntityStateSchema,
      read: (ids) => {
        const svc = incidentServiceRef;
        if (!svc) {
          throw new Error(
            "incident entity read before init: service not yet resolved",
          );
        }
        return createIncidentEntityRead(svc)(ids);
      },
    });
    entityPoint.registerChangeDeriver({
      kind: INCIDENT_ENTITY_KIND,
      derive: deriveIncidentTriggerEvents,
      toPayload: incidentChangeToPayload,
    });
    const onEntityChanged = entityPoint.onEntityChanged;

    // Register the `incident` artifact type so `incident.create` can
    // `produces` it and the close/update actions can `consumes` it.
    const automationArtifactTypes = env.getExtensionPoint(
      automationArtifactTypeExtensionPoint,
    );
    automationArtifactTypes.registerArtifactType(
      incidentArtifactType,
      pluginMetadata,
    );

    let incidentCache:
      | ReturnType<typeof createIncidentCache>
      | undefined;

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        signalService: coreServices.signalService,
        eventBus: coreServices.eventBus,
        cacheManager: coreServices.cacheManager,
        advisoryLock: coreServices.advisoryLock,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
      },
      init: async ({
        logger,
        database,
        rpc,
        rpcClient,
        signalService: rawSignalService,
        eventBus,
        cacheManager,
        advisoryLock,
        resourceResolverRegistry,
      }) => {
        logger.debug("🔧 Initializing Incident Backend...");

        // Every INCIDENT_UPDATED broadcast also tells triage its incident
        // issues may have changed (it evicts its shared-cache entry).
        const triageNotifier = createTriageChangeNotifier();
        const signalService = withTriageNotify({
          signalService: rawSignalService,
          signals: [INCIDENT_UPDATED],
          notifier: triageNotifier,
        });

        const catalogClient = rpcClient.forPlugin(CatalogApi);
        const authClient = rpcClient.forPlugin(AuthApi);
        const notificationClient = rpcClient.forPlugin(NotificationApi);

        const typedDb = database as SafeDatabase<typeof schema>;
        const service = new IncidentService(typedDb, advisoryLock);
        // Publish the service for the PLUGIN-BACKED entity `read` accessor
        // (defined in register()). Mutations only run from here onward.
        incidentServiceRef = service;

        // Resolve/search incidents by name for the Teams admin UI (team grants
        // are stored as opaque incident.incident:<id> rows). Lets the auth
        // backend render grants by name and power the grant picker.
        resourceResolverRegistry.register("incident.incident", {
          readAccessRuleId: qualifyAccessRuleId(
            pluginMetadata,
            incidentAccess.incident.read,
          ),
          resolveNames: async (ids) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({ id: schema.incidents.id, title: schema.incidents.title })
              .from(schema.incidents)
              .where(inArray(schema.incidents.id, ids));
            return new Map(rows.map((r) => [r.id, r.title]));
          },
          search: async (query, limit) => {
            const rows = await typedDb
              .select({ id: schema.incidents.id, title: schema.incidents.title })
              .from(schema.incidents)
              .where(ilike(schema.incidents.title, `%${query}%`))
              .limit(limit);
            return rows.map((r) => ({ id: r.id, name: r.title }));
          },
        });

        // Team access inheritance: an incident follows the system(s) it is
        // attached to. Operational: a Responder (or higher) on ANY attached
        // system may read, acknowledge and resolve it; changing it needs the
        // Editor role on any attached system; a system a team cannot see
        // hides the incidents attached only to private systems.
        resourceResolverRegistry.inheritance.register({
          childType: incidentResourceTypes.incident,
          parentType: "catalog.system",
          kind: "operational",
          parentsOf: ({ childIds }) => service.listSystemIdsByIncident(childIds),
          childrenOf: ({ parentIds }) =>
            service.listIncidentIdsBySystems(parentIds),
        });

        const cache = createIncidentCache({
          cacheManager,
          logger,
          onLinksChanged: () =>
            resourceResolverRegistry.inheritance.linksChanged({
              childType: incidentResourceTypes.incident,
            }),
        });
        incidentCache = cache;
        const router = createRouter({
          service,
          signalService,
          eventBus,
          catalogClient,
          notificationClient,
          authClient,
          logger,
          cache,
          getIncidentEntity: () => incidentEntity,
        });
        rpc.registerRouter(router, incidentContract);

        // Register incident actions with the Automation platform. We
        // capture the service in closure here (rather than via a
        // service ref + ctx.getService at execute time) because the
        // service has no per-request state — one instance for the life
        // of the plugin is correct.
        const automationActions = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        for (const action of createIncidentActions({
          service,
          getIncidentEntity: () => incidentEntity,
          eventBus,
        })) {
          automationActions.registerAction(action, pluginMetadata);
        }

        // Register this plugin's AI tools (create/update/delete/addUpdate/
        // resolve/addLink/removeLink) into the AI registry via the extension
        // point - owned here, not in ai-backend.
        const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
        for (const tool of buildIncidentAiTools()) {
          aiToolExt.registerTool(tool, pluginMetadata);
        }


        // Contribute open incidents to triage (Home + the AI `system.issues`
        // tool): one issue per OPEN incident and affected system, read
        // globally from the incident tables and derived with the SAME shared
        // deriver as the dashboard filler. Triage gates it on `incident.read`.
        env.getExtensionPoint(triageIssuesExtensionPoint).contribute(
          createIncidentTriageSource({ service, notifier: triageNotifier }),
          pluginMetadata,
        );
        // "My tasks": open incidents waiting for an update, for managers.
        env.getExtensionPoint(triageTasksExtensionPoint).contribute(
          createIncidentTaskSource({
            service,
            resolver: createSystemAccessResolver(rpcClient),
          }),
          pluginMetadata,
        );

        // System hub: open incidents + incident activity for one system,
        // served through the same cached per-system read as the incident API.
        env.getExtensionPoint(systemHubExtensionPoint).contribute(
          createIncidentHubContributor({
            db: typedDb,
            getIncidentsForSystem: (systemId) =>
              cache.wrapSystem(systemId, () =>
                service.getIncidentsForSystem(systemId),
              ),
          }),
          pluginMetadata,
        );

        // Register "Create incident" command in the command palette
        registerSearchProvider({
          pluginMetadata,
          commands: [
            {
              id: "create",
              title: "Create incident",
              subtitle: "Report a new incident affecting systems",
              iconName: "CircleAlert",
              route:
                resolveRoute(incidentRoutes.routes.overview) + "?action=create",
              requiredAccessRules: [incidentAccess.incident.operate],
              // Team-scoped: a team that may create/manage incidents sees this
              // even without the global rule (see command-common filterByAccessRules).
              manageCapability: { objectType: incidentResourceTypes.incident },
            },
            {
              id: "manage",
              title: "Manage incidents",
              subtitle: "Manage incidents affecting systems",
              iconName: "CircleAlert",
              shortcuts: ["meta+shift+i", "ctrl+shift+i"],
              route: resolveRoute(incidentRoutes.routes.overview),
              requiredAccessRules: [incidentAccess.incident.manage],
              // Team-scoped: a team that may create/manage incidents sees this
              // even without the global rule (see command-common filterByAccessRules).
              manageCapability: { objectType: incidentResourceTypes.incident },
            },
          ],
        });

        logger.debug("✅ Incident Backend initialized.");
      },
      // Subscribe to catalog system deletion (clean up incident
      // associations) + register subscription specs. Per-system /
      // per-group notification group lifecycle is fully owned by
      // notification-backend now — incident never touches it.
      afterPluginsReady: async ({
        database,
        logger,
        rpcClient,
        advisoryLock,
      }) => {
        const typedDb = database as SafeDatabase<typeof schema>;
        const service = new IncidentService(typedDb, advisoryLock);
        const notificationClient = rpcClient.forPlugin(NotificationApi);

        await Promise.all([
          notificationClient.registerSubscriptionSpec(
            specToRegistration(incidentSystemSubscription),
          ),
          notificationClient.registerSubscriptionSpec(
            specToRegistration(incidentGroupSubscription),
          ),
        ]);

        // React to catalog system deletion (tombstone) via the reactive
        // `catalog-system` entity instead of the (being-removed)
        // `system.deleted` hook (§10.1). `work-queue` delivery preserved:
        // association cleanup is a side-effecting write that must run once
        // per cluster, not per-instance.
        onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstone only
            const systemId = change.id;
            logger.debug(
              `Cleaning up incident associations for deleted system: ${systemId}`,
            );
            await service.removeSystemAssociations(systemId);
            await incidentCache?.invalidateSystem(systemId);
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "incident-system-cleanup",
          },
        });

        logger.debug("✅ Incident Backend afterPluginsReady complete.");
      },
    });
  },
});

// Re-export hooks for other plugins to use
export { incidentHooks } from "./hooks";
