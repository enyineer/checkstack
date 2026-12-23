import { legacyApi } from "./legacy-api";
import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import { dependencyAlertType, dependencyHooks } from "@checkstack/dependency-common";
import * as schema from "./schema";
import {
  type EmitHookFn,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  createTriageChangeNotifier,
  triageIssueSourceExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
import {
  dependencyResource,
  dependencyCapabilities,
  dependencyAccess,
  dependencyRoutes,
  pluginMetadata,
  dependencyContract,
  DEPENDENCY_CHANGED,
  DEPENDENCY_WARNINGS_CHANGED,
} from "@checkstack/dependency-common";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint, automationTriggerExtensionPoint, entityExtensionPoint, type EntityHandle } from "@checkstack/automation-backend-api";
import { DependencyService } from "./services/dependency-service";
import { WarningEvaluationService } from "./services/warning-evaluation-service";
import type { SystemStatus } from "./services/warning-evaluation-service";
import { buildSystemStatuses } from "./services/fetch-system-statuses";
import { createRouter } from "./router";
import {
  createDependencyLifecycle,
  removeSystemEdges,
} from "./services/dependency-lifecycle";
import {
  createDependencyActions,
  dependencyArtifactType,
  dependencyEntityTriggers,
  dependencyTriggers,
} from "./automations";
import { CatalogApi, catalogSystemResource } from "@checkstack/catalog-common";
import { HealthCheckApi, healthStatusToKind } from "@checkstack/healthcheck-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import { IncidentApi } from "@checkstack/incident-common";
import { NotificationApi } from "@checkstack/notification-common";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
  systemHubExtensionPoint,
} from "@checkstack/catalog-backend-api";
import { createDependencyHubContributor } from "./system-hub";
import {
  HEALTH_ENTITY_KIND,
  classifyHealthChange,
} from "@checkstack/healthcheck-backend-api";
import { evaluateAndNotifyDownstream } from "./notifications";
import {
  dependencyEdgeEntity,
  createDependencyEntityRead,
  dependencyChangeToPayload,
  type DependencyEdgeState,
} from "./dependency-entity";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";
import { registerDependencyGitOpsKinds } from "./dependency-gitops-kinds";
import { createDependencyTriageSource } from "./triage-source";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { dependencyTourContribution } from "@checkstack/dependency-common";

// The plugin's hook emitter, available from `afterPluginsReady` on (GitOps and
// automation writes run later).
let storedEmitHook: EmitHookFn | undefined;

// =============================================================================
// Plugin Definition
// =============================================================================

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    const dependencyRegistration = env.registerResource({
      resource: dependencyResource,
      inherits: { parent: catalogSystemResource, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(dependencyCapabilities));

    // Every dependency edit and warning transition also tells triage its
    // dependency issues may have changed (it evicts its shared-cache entry).
    const triageNotifier = createTriageChangeNotifier();
    const notifyingSignals = (
      signalService: Parameters<typeof withTriageNotify>[0]["signalService"],
    ) =>
      withTriageNotify({
        signalService,
        signals: [DEPENDENCY_CHANGED, DEPENDENCY_WARNINGS_CHANGED],
        notifier: triageNotifier,
      });

    env.registerInit({
      clients: { catalog: CatalogApi, healthCheck: HealthCheckApi, incident: IncidentApi, maintenance: MaintenanceApi, notification: NotificationApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        signalService: coreServices.signalService,
        auth: coreServices.auth,
      },
      init: async ({ clients: { catalog: catalogClient, healthCheck: healthCheckClient },
        logger,
        database,
        rpc,
        signalService: rawSignalService,
        auth,
      }) => {
        logger.debug("🔧 Initializing Dependency Backend...");
        // Declare the dependency-impact alert type: notifyFollowers rejects an
        // alert type no plugin registered, so without this every cascade
        // notification would be dropped.
        env
          .getExtensionPoint(notificationFollowExtensionPoint)
          .registerAlertType(dependencyAlertType);
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(dependencyTourContribution);
        // ─── Automation Platform: triggers + artifact type ─────────────────
        // The three entity-driven triggers are declared on the `dependency-edge`
        // entity below; only the hook-backed one is registered directly.
        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );
        for (const trigger of dependencyTriggers) {
          automationTriggers.register(trigger);
        }
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(dependencyArtifactType);
        // Team access inheritance: an edge follows BOTH systems it connects.
        // Configuration kind: anyone with a role on either system may read it,
        // but changing it needs the Editor role on the source AND the target.
        // A private system hides its edges from global readers; an edge between
        // two private systems is private.
        const announceLinksChanged = () =>
  dependencyRegistration.linksChanged();
        const signalService = notifyingSignals(rawSignalService);


        const service = new DependencyService(
          database as SafeDatabase<typeof schema>,
          { onLinksChanged: announceLinksChanged },
        );
        dependencyRegistration.provide({
          links: {
            parentsOf: ({ childIds }) =>
              service.listSystemIdsByDependency(childIds),
            childrenOf: ({ parentIds }) =>
              service.listDependencyIdsBySystems(parentIds),
          },
        });
        // ─── Reactive `dependency-edge` entity (§10.5) ─────────────────────
        // PLUGIN-BACKED (Model B): the `dependencies` table IS the current-state
        // storage. `read` routes straight to the service's batched authoritative
        // read — no framework `entity_state` row, so no `indexes` (those only
        // apply to store-backed kinds).
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        const dependencyEntity: EntityHandle<DependencyEdgeState> =
          entityPoint.defineEntity({
          ...dependencyEdgeEntity,
          read: (ids) => createDependencyEntityRead(service)(ids),
          triggers: dependencyEntityTriggers,
          toPayload: dependencyChangeToPayload,
        });
        // The propagation cursor is internal bookkeeping (§5): derived
        // per-system state is reachable via the `health` entity, not this table.
        entityPoint.declareNonReactiveState({
          table: "dependency_derived_states",
          reason: "bookkeeping",
          note: "Propagation cursor for downstream impact evaluation. Derived per-system state is reachable via the health entity.",
        });

        // The ONE write path for dependency edges, shared by the RPC router,
        // the GitOps extension and the automation actions so their side
        // effects (entity triggers, signals, validation, grant release)
        // cannot diverge.
        const lifecycle = createDependencyLifecycle({
          service,
          signalService,
          auth,
          logger,
          getDependencyEntity: () => dependencyEntity,
          getEmitHook: () => storedEmitHook,
        });

        // ─── GitOps Entity Kind Registration ─────────────────────────────
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        registerDependencyGitOpsKinds({
          kindRegistry,
          getService: () => service,
          getLifecycle: () => lifecycle,
        });
        const warningService = new WarningEvaluationService();

        const router = createRouter({
          service,
          lifecycle,
          warningService,
          catalogClient,
          healthCheckClient,
          logger,
        });
        rpc.registerRouter({ router, contract: dependencyContract, legacyApi });

        // Contribute dependency warnings to triage (Home + the AI
        // `system.issues` tool): one issue per affected upstream, evaluated
        // globally from the shared `dependencies` table (identical on every
        // pod). Triage gates them on `dependency.read`.
        env.getExtensionPoint(triageIssueSourceExtensionPoint).register(
          createDependencyTriageSource({
            service,
            warningService,
            catalogClient,
            healthCheckClient,
            logger,
            notifier: triageNotifier,
          }),
        );

        // System hub: who depends on this system, transitively, and how they
        // are doing. Names and statuses are trusted lookups for the walked ids
        // only; the contributor filters them to the caller's readable systems.
        env.getExtensionPoint(systemHubExtensionPoint).register(
          createDependencyHubContributor({
            db: database as SafeDatabase<typeof schema>,
            resolveNames: async (systemIds) => {
              const wanted = new Set(systemIds);
              const { systems } = await catalogClient.listSystems();
              return new Map(
                systems
                  .filter((system) => wanted.has(system.id))
                  .map((system) => [system.id, system.name]),
              );
            },
            resolveStatuses: async ({ systemIds, environmentId }) => {
              const { statuses } =
                await healthCheckClient.getBulkSystemHealthStatus({
                  systemIds,
                  environmentId: environmentId ?? undefined,
                });
              return new Map(
                Object.entries(statuses).map(([id, status]) => [
                  id,
                  healthStatusToKind({ status: status.status }),
                ]),
              );
            },
          }),
        );

        // Register the "Dependency map" navigation command in the command
        // palette so the sidebar destination is reachable from Cmd+K.
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "map",
              label: "Dependency map",
              subtitle: "View the full system-topology graph",
              iconName: "GitBranch",
              route: resolveRoute(dependencyRoutes.routes.map),
              gate: { anyRule: [dependencyAccess.dependency.read] },
            },
          ],
        });

        logger.debug("✅ Dependency Backend initialized.");
        return { lifecycle };
      },
      afterPluginsReady: async ({ clients: { catalog: catalogClient, healthCheck: healthCheckClient, maintenance: maintenanceClient, incident: incidentClient, notification: notificationClient },
        database,
        logger,
        emitHook,
        signalService: rawSignalService,
        initResult,
      }) => {
        const { lifecycle } = initResult;
        storedEmitHook = emitHook;
        const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);
        const signalService = notifyingSignals(rawSignalService);
        // Bound callback that fires `dependency.impact.propagated`
        // when `evaluateAndNotifyDownstream` reports actual downstream
        // state transitions. Local so we don't pass the full
        // `emitHook` into helper modules that should only know about
        // the one hook they fire.
        const emitImpactPropagated = (event: {
          sourceSystemId: string;
          affectedSystems: Array<{
            systemId: string;
            previousState: string | null;
            newState: string | null;
          }>;
          timestamp: string;
        }) =>
          emitHook({
            hook: dependencyHooks.impactPropagated,
            payload: event,
            occurredAt: new Date(event.timestamp),
          });
        const typedDb = database as SafeDatabase<typeof schema>;
        const service = new DependencyService(typedDb, {
          onLinksChanged: () => dependencyRegistration.linksChanged(),
        });
        const warningService = new WarningEvaluationService();

        // Register automation actions now that `emitHook` is available.
        const automationActions = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        for (const action of createDependencyActions({
          service,
          emitHook,
          lifecycle,
        })) {
          automationActions.register(action);
        }


        /**
         * Build system statuses (incl. per-environment slices) for warning
         * evaluation. Delegates to the shared builder used by the router.
         */
        async function fetchSystemStatuses(
          systemIds: string[],
        ): Promise<Map<string, SystemStatus>> {
          return buildSystemStatuses({
            systemIds,
            catalogClient,
            healthCheckClient,
            logger,
          });
        }

        // Cross-plugin consumers now react to the reactive `catalog-system`
        // / `health` ENTITY changes via `onEntityChanged` instead of the
        // (being-removed) catalog/healthcheck hooks (§10.5). All keep
        // `work-queue` delivery: cleanup + downstream-propagation are
        // side-effecting writes that must run exactly once per cluster, not
        // per-instance (broadcast would re-run them N times).

        // Subscribe to catalog system deletion (tombstone) to clean up edges
        onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstone only
            const systemId = change.id;
            logger.debug(
              `Cleaning up dependencies for deleted system: ${systemId}`,
            );
            await removeSystemEdges({ service, emitHook, systemId });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "dependency-system-cleanup",
            staleAfterSeconds: "never",
          },
        });

        // Upstream health DEGRADED → evaluate downstream dependents
        onEntityChanged({
          kind: HEALTH_ENTITY_KIND,
          handler: async (change) => {
            const { systemId, degraded, previousStatus, newStatus } =
              classifyHealthChange(change);
            if (!degraded) return;
            logger.debug(
              `Upstream ${systemId} degraded (${previousStatus} → ${newStatus}), evaluating downstream dependencies`,
            );
            await evaluateAndNotifyDownstream({
              changedSystemId: systemId,
              db: typedDb,
              dependencyService: service,
              warningService,
              fetchSystemStatuses,
              catalogClient,
              notificationClient,
              maintenanceClient,
              incidentClient,
              signalService,
              logger,
              emitImpactPropagated,
              occurredAt: new Date(change.occurredAt),
            });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "dependency-notification-evaluator",
            // Keeps the stored state right, but tells nobody when it is late.
            staleAfterSeconds: "never",
          },
        });

        // Upstream health RECOVERED → evaluate downstream dependents
        onEntityChanged({
          kind: HEALTH_ENTITY_KIND,
          handler: async (change) => {
            const { systemId, recovered } = classifyHealthChange(change);
            if (!recovered) return;
            logger.debug(
              `Upstream ${systemId} recovered, evaluating downstream dependencies`,
            );
            await evaluateAndNotifyDownstream({
              changedSystemId: systemId,
              db: typedDb,
              dependencyService: service,
              warningService,
              fetchSystemStatuses,
              catalogClient,
              notificationClient,
              maintenanceClient,
              incidentClient,
              signalService,
              logger,
              emitImpactPropagated,
              occurredAt: new Date(change.occurredAt),
            });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "dependency-notification-recovery",
            // Like the evaluator above.
            staleAfterSeconds: "never",
          },
        });

        logger.debug("✅ Dependency Backend afterPluginsReady complete.");
      },
    });
  },
});

