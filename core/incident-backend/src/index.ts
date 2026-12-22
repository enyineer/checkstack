import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { incidentsOpenedCounter } from "./usage-counter";
import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import { inArray, ilike } from "drizzle-orm";
import {
  createSystemAccessResolver,
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  triageTasksExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
import {
  incidentCapabilities,
  incidentAccess,
  incidentResource,
  incidentInternalRule,
  pluginMetadata,
  incidentContract,
  incidentRoutes,
  incidentTarget,
  incidentAlertType,
  INCIDENT_UPDATED,
  incidentHooks,
} from "@checkstack/incident-common";
import { announceInTransaction, emitHookOf } from "./hooks";
import {
  problemLinkTypeExtensionPoint,
  problemMuteSourceExtensionPoint,
} from "@checkstack/problems-backend-api";
import { wireIncidentProblems } from "./problems";
import {
  createBackendPlugin,
  coreServices,
  containsPattern,
} from "@checkstack/backend-api";
import { statusWidgetTypeExtensionPoint } from "@checkstack/status-page-backend-api";
import { registerIncidentStatusWidgets } from "./status-page-widget";
import { widgetExtensionPoint } from "@checkstack/embed-backend-api";
import { registerIncidentEmbedWidgets } from "./embed-widget";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint, automationOutcomeExtensionPoint, automationTemplateExtensionPoint, entityExtensionPoint, type EntityHandle } from "@checkstack/automation-backend-api";
import { incidentAutomationTemplates } from "./automation-templates";
import { registerIncidentOutcomes } from "./automation-outcomes";
import {
  NotificationApi,
} from "@checkstack/notification-common";
import { IncidentService } from "./service";
import { createRouter } from "./router";
import { CatalogApi, catalogSystemResource } from "@checkstack/catalog-common";
import { AuthApi } from "@checkstack/auth-common";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
  systemHubExtensionPoint,
} from "@checkstack/catalog-backend-api";
import { createIncidentHubContributor } from "./system-hub";
import {
  incidentEntity as incidentEntityType,
  createIncidentEntityRead,
  incidentChangeToPayload,
  type IncidentEntityState,
} from "./incident-entity";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { resolveRoute } from "@checkstack/common";
import { createIncidentCache } from "./cache";
import {
  createIncidentActions,
  incidentArtifactType,
  incidentTriggers,
} from "./automations";
import {
  createIncidentTaskSource,
  createIncidentTriageSource,
} from "./triage-source";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { incidentTourContribution } from "@checkstack/incident-common";

// =============================================================================
// Plugin Definition
// =============================================================================

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerAccessRules([incidentInternalRule]);
    // Team access inheritance: an incident follows the system(s) it is
    // attached to. Operational: a Responder (or higher) on ANY attached
    // system may read, acknowledge and resolve it; changing it needs the
    // Editor role on any attached system; a system a team cannot see
    // hides the incidents attached only to private systems.
    const incidentRegistration = env.registerResource({
      resource: incidentResource,
      inherits: { parent: catalogSystemResource, kind: "operational" },
    });
    env.registerCapabilities(Object.values(incidentCapabilities));

    let incidentCache:
      | ReturnType<typeof createIncidentCache>
      | undefined;

    env.registerInit({
      clients: { auth: AuthApi, catalog: CatalogApi, notification: NotificationApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        signalService: coreServices.signalService,
        eventBus: coreServices.eventBus,
        cacheManager: coreServices.cacheManager,
        advisoryLock: coreServices.advisoryLock,
      },
      init: async ({ clients: { catalog: catalogClient, auth: authClient, notification: notificationClient },
        logger,
        database,
        rpc,
        rpcClient,
        signalService: rawSignalService,
        eventBus,
        cacheManager,
        advisoryLock,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(incidentTourContribution);
        // Opt-in anonymous usage reporting (see usage-reporting-backend).
        incidentsOpenedCounter.current = env
          .getExtensionPoint(usageMetricsExtensionPoint)
          .register({
            kind: "counter",
            name: "incidents_opened",
            label: "Incidents opened",
            description: "How many incidents were opened (a count, no content).",
            unit: "incidents",
          });

        // Status-page "Incidents" widget, owned by incident-backend (it owns
        // incidents + their public-safe projection). Buffered behind the
        // status-page extension point — status-page never depends on incident.
        registerIncidentStatusWidgets(
          env.getExtensionPoint(statusWidgetTypeExtensionPoint),
        );
        registerIncidentEmbedWidgets(env.getExtensionPoint(widgetExtensionPoint));

        // The incident triggers (`incident.created` / `.updated` / `.resolved`)
        // are declared on the `incident` entity below (they fire on its
        // changes); their `contextKey` lets wait_for_trigger match resume events
        // back to the originating incident.

        // Register the `incident` artifact type so `incident.create` can
        // `produces` it and the close/update actions can `consumes` it.
        const automationArtifactTypes = env.getExtensionPoint(
          automationArtifactTypeExtensionPoint,
        );
        automationArtifactTypes.register(
          incidentArtifactType,
        );

        // Make incidents followable and declare the incident alert type (the
        // platform persists both once every plugin is ready). Followers of a
        // system or group are covered through the affected systems passed as
        // parents with each notification.
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(incidentTarget);
        follows.registerAlertType(incidentAlertType);

        logger.debug("🔧 Initializing Incident Backend...");

        // Every INCIDENT_UPDATED broadcast also tells triage its incident
        // issues may have changed (it evicts its shared-cache entry).
        const triageNotifier = createTriageChangeNotifier();
        const signalService = withTriageNotify({
          signalService: rawSignalService,
          signals: [INCIDENT_UPDATED],
          notifier: triageNotifier,
        });


        const typedDb = database as SafeDatabase<typeof schema>;
        const service = new IncidentService(typedDb, advisoryLock);
        // ─── Reactive `incident` entity (§10.1) ────────────────────────────
        // PLUGIN-BACKED (Model B): the `incidents` + `incident_systems` tables ARE
        // the current-state storage. `read` routes straight to the service's
        // batched authoritative read — no framework `entity_state` row, so no
        // `indexes` (those only apply to store-backed kinds).
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const incidentEntity: EntityHandle<IncidentEntityState> =
          entityPoint.defineEntity({
          ...incidentEntityType,
          read: (ids) => createIncidentEntityRead(service)(ids),
          triggers: incidentTriggers,
          toPayload: incidentChangeToPayload,
        });

        // Outcome triggers / conditions over the `incident` entity
        // ("Incident opened", "System has an open incident", ...).
        registerIncidentOutcomes({
          outcomes: env.getExtensionPoint(automationOutcomeExtensionPoint),
          deps: {
            listOpenIncidentIdsForSystems: (systemIds) =>
              service.listOpenIncidentIdsForSystems(systemIds),
            openAtSeveritySince: async ({ incidentId }) =>
              (await incidentEntity.inStateSince({ id: incidentId, field: "severity" })) ??
              (await service.getIncidentCreatedAt(incidentId)),
          },
        });

        // Resolve/search incidents by name for the Teams admin UI (team grants
        // are stored as opaque incident.incident:<id> rows) and expose the
        // incident -> system links for team access inheritance.
        incidentRegistration.provide({
          resolver: {
            resolve: async ({ ids }) => {
              if (ids.length === 0) return new Map();
              const rows = await typedDb
                .select({ id: schema.incidents.id, title: schema.incidents.title })
                .from(schema.incidents)
                .where(inArray(schema.incidents.id, ids));
              return new Map(rows.map((r) => [r.id, { id: r.id, name: r.title }]));
            },
            search: async ({ query, limit }) => {
              const rows = await typedDb
                .select({ id: schema.incidents.id, title: schema.incidents.title })
                .from(schema.incidents)
                .where(ilike(schema.incidents.title, containsPattern(query)))
                .limit(limit);
              return { items: rows.map((r) => ({ id: r.id, name: r.title })) };
            },
          },
          links: {
            parentsOf: ({ childIds }) => service.listSystemIdsByIncident(childIds),
            childrenOf: ({ parentIds }) =>
              service.listIncidentIdsBySystems(parentIds),
          },
        });

        const cache = createIncidentCache({
          cacheManager,
          logger,
          onLinksChanged: () => incidentRegistration.linksChanged(),
        });
        incidentCache = cache;

        // Problems: the `incident.incident` link type (linked problems, their
        // lifecycle on the timeline as internal updates) and the incident
        // suppression mute source. See ./problems.ts.
        const onTimelineChanged = async ({
          incidentId,
          systemIds,
        }: {
          incidentId: string;
          systemIds: string[];
        }) => {
          await cache.invalidateForMutation({ incidentId, systemIds });
          await signalService.broadcast({
            signal: INCIDENT_UPDATED,
            payload: {
              incidentId,
              systemIds,
              action: "updated",
            },
          });
          // The timeline entry's `updated` event was already recorded in the
          // write's own transaction (see `announceInTransaction` callers).
        };
        const { links: problemLinks, mute: incidentMute } = wireIncidentProblems({
          linkTypes: env.getExtensionPoint(problemLinkTypeExtensionPoint),
          muteSources: env.getExtensionPoint(problemMuteSourceExtensionPoint),
          service,
          emitHook: emitHookOf({ eventBus }),
          onTimelineChanged,
        });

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
          problemLinks,
        });
        rpc.registerRouter({ router, contract: incidentContract });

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
          problemLinks,
          // `incident.create` checks problem reads with the automation's
          // service account, resolved LIVE (current rules + teams), never a
          // trusted service principal.
          resolveRunPrincipal: async ({ runAs }) => {
            const enriched = await authClient.enrichApplicationPrincipal({
              applicationId: runAs,
            });
            if (!enriched) return;
            return {
              type: "application",
              id: enriched.id,
              name: enriched.name,
              roles: enriched.roles,
              accessRules: enriched.accessRules,
              teamIds: enriched.teamIds,
            };
          },
          onTimelineChanged,
        })) {
          automationActions.register(action);
        }
        // Ready-made automations for the template gallery.
        const automationTemplates = env.getExtensionPoint(
          automationTemplateExtensionPoint,
        );
        for (const template of incidentAutomationTemplates) {
          automationTemplates.register(template);
        }


        // Contribute open incidents to triage (Home + the AI `system.issues`
        // tool): one issue per OPEN incident and affected system, read
        // globally from the incident tables and derived with the SAME shared
        // deriver as the dashboard filler. Triage gates it on `incident.read`.
        env.getExtensionPoint(triageIssuesExtensionPoint).register(
          createIncidentTriageSource({ service, notifier: triageNotifier }),
        );
        // "My tasks": open incidents waiting for an update, for managers.
        env.getExtensionPoint(triageTasksExtensionPoint).register(
          createIncidentTaskSource({
            service,
            resolver: createSystemAccessResolver(rpcClient),
          }),
        );

        // System hub: open incidents + incident activity for one system,
        // served through the same cached per-system read as the incident API.
        env.getExtensionPoint(systemHubExtensionPoint).register(
          createIncidentHubContributor({
            db: typedDb,
            getIncidentsForSystem: (systemId) =>
              cache.wrapSystem(systemId, () =>
                service.getIncidentsForSystem(systemId),
              ),
          }),
        );

        // Register "Create incident" command in the command palette
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "create",
              title: "Create incident",
              subtitle: "Report a new incident affecting systems",
              iconName: "CircleExclamationPoint",
              route: resolveRoute(incidentRoutes.routes.create),
              requiredAccessRules: [incidentAccess.incident.operate],
              // Team-scoped: a team that may create/manage incidents sees this
              // even without the global rule (see command-common filterByAccessRules).
              manageCapability: { objectType: incidentResource.type },
            },
            {
              id: "manage",
              title: "Manage incidents",
              subtitle: "Manage incidents affecting systems",
              iconName: "CircleExclamationPoint",
              shortcuts: ["meta+shift+i", "ctrl+shift+i"],
              route: resolveRoute(incidentRoutes.routes.overview),
              requiredAccessRules: [incidentAccess.incident.manage],
              // Team-scoped: a team that may create/manage incidents sees this
              // even without the global rule (see command-common filterByAccessRules).
              manageCapability: { objectType: incidentResource.type },
            },
          ],
        });

        logger.debug("✅ Incident Backend initialized.");
        return { incidentMute };
      },
      // Subscribe to catalog system deletion (clean up incident
      // associations). Follows of systems and groups are owned by
      // notification-backend; incident never touches them.
      afterPluginsReady: async ({
        database,
        logger,
        advisoryLock,
        eventBus,
        initResult,
      }) => {
        const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);
        const typedDb = database as SafeDatabase<typeof schema>;
        const service = new IncidentService(typedDb, advisoryLock);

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
            // The incidents that lost the system changed (their systemIds): each
            // `updated` event is recorded in the removal's own transaction.
            await service.removeSystemAssociations(systemId, {
              inTransaction: announceInTransaction({
                emitHook: emitHookOf({ eventBus }),
                event: "updated",
                extra: ["systemIds"],
              }),
            });
            await incidentCache?.invalidateSystem(systemId);
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "incident-system-cleanup",
            staleAfterSeconds: "never",
          },
        });

        // Ask the incident mute again whenever an incident changes (resolved,
        // suppression switched off, systems removed, deleted): problems it
        // silenced and no longer covers send one "still open". The lifecycle
        // hooks fire on EVERY incident write, from the API and from
        // automations; `work-queue` = once per cluster. The problems sweep
        // catches anything this misses. One subscription per hook (a worker
        // group is unique within a plugin).
        for (const [event, hook] of Object.entries(incidentHooks)) {
          await eventBus.subscribe({
            hook,
            listener: async ({ incidentId }) => {
              await initResult.incidentMute.ended({ muteId: incidentId });
            },
            options: {
              mode: "work-queue",
              workerGroup: `incident-problem-mutes-${event}`,
              staleAfterSeconds: "never",
            },
          });
        }

        logger.debug("✅ Incident Backend afterPluginsReady complete.");
      },
    });
  },
});
