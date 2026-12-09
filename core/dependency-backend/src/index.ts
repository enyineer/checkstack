import * as schema from "./schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend";
import {
  dependencyAccessRules,
  dependencyCapabilities,
  dependencyAccess,
  dependencyResourceTypes,
  dependencyRoutes,
  pluginMetadata,
  dependencyContract,
  dependencySystemSubscription,
  dependencyGroupSubscription,
  DEPENDENCY_CHANGED,
  DEPENDENCY_WARNINGS_CHANGED,
} from "@checkstack/dependency-common";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import { registerSearchProvider } from "@checkstack/command-backend";
import {
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
  automationTriggerExtensionPoint,
  entityExtensionPoint,
  type EntityHandle,
} from "@checkstack/automation-backend";
import { DependencyService } from "./services/dependency-service";
import { WarningEvaluationService } from "./services/warning-evaluation-service";
import type { SystemStatus } from "./services/warning-evaluation-service";
import { buildSystemStatuses } from "./services/fetch-system-statuses";
import { createRouter } from "./router";
import {
  createDependencyActions,
  dependencyArtifactType,
  dependencyTriggers,
} from "./automations";
import { dependencyHooks } from "./hooks";
import { CatalogApi, catalogResourceTypes } from "@checkstack/catalog-common";
import { HealthCheckApi, healthStatusToKind } from "@checkstack/healthcheck-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import { IncidentApi } from "@checkstack/incident-common";
import { NotificationApi } from "@checkstack/notification-common";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
  systemHubExtensionPoint,
} from "@checkstack/catalog-backend";
import { createDependencyHubContributor } from "./system-hub";
import {
  HEALTH_ENTITY_KIND,
  classifyHealthChange,
} from "@checkstack/healthcheck-backend";
import { evaluateAndNotifyDownstream } from "./notifications";
import {
  DEPENDENCY_EDGE_ENTITY_KIND,
  DependencyEdgeStateSchema,
  createDependencyEntityRead,
  dependencyChangeToPayload,
  deriveDependencyTriggerEvents,
  type DependencyEdgeState,
} from "./dependency-entity";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
import { registerDependencyGitOpsKinds } from "./dependency-gitops-kinds";
import { createDependencyTriageSource } from "./triage-source";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { dependencyTourContribution } from "@checkstack/dependency-common";

// =============================================================================
// Plugin Definition
// =============================================================================

// Reactive `dependency-edge` entity handle (§10.5). Defined in register();
// mutated from the router/actions onward.
let dependencyEntity: EntityHandle<DependencyEdgeState> | undefined;

// The DependencyService is created in init() (it needs the resolved
// database), but the PLUGIN-BACKED entity `read` accessor must be supplied at
// `defineEntity` time in register(). This holder bridges the two: the `read`
// closure resolves the service lazily, and init() sets it before any mutation
// runs (the registry only mutates from init() onward).
let dependencyServiceRef: DependencyService | undefined;

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Welcome-tour chapters (shown in the UI and listed by the assistant).
    env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(dependencyTourContribution);
    env.registerAccessRules(dependencyAccessRules);
    env.registerCapabilities(Object.values(dependencyCapabilities));
    env.registerSubscriptionSpecs([
      dependencySystemSubscription,
      dependencyGroupSubscription,
    ]);

    // ─── Automation Platform: triggers + artifact type ─────────────────
    const automationTriggers = env.getExtensionPoint(
      automationTriggerExtensionPoint,
    );
    for (const trigger of dependencyTriggers) {
      automationTriggers.registerTrigger(trigger, pluginMetadata);
    }
    env
      .getExtensionPoint(automationArtifactTypeExtensionPoint)
      .registerArtifactType(dependencyArtifactType, pluginMetadata);

    // ─── Reactive `dependency-edge` entity (§10.5) ─────────────────────
    // PLUGIN-BACKED (Model B): the `dependencies` table IS the current-state
    // storage. `read` routes straight to the service's batched authoritative
    // read — no framework `entity_state` row, so no `indexes` (those only
    // apply to store-backed kinds). The `read` closure resolves the service
    // set by init() (mutations only happen from init on).
    const entityPoint = env.getExtensionPoint(entityExtensionPoint);
    dependencyEntity = entityPoint.defineEntity<DependencyEdgeState>({
      kind: DEPENDENCY_EDGE_ENTITY_KIND,
      state: DependencyEdgeStateSchema,
      read: (ids) => {
        const svc = dependencyServiceRef;
        if (!svc) {
          throw new Error(
            "dependency entity read before init: service not yet resolved",
          );
        }
        return createDependencyEntityRead(svc)(ids);
      },
    });
    entityPoint.registerChangeDeriver({
      kind: DEPENDENCY_EDGE_ENTITY_KIND,
      derive: deriveDependencyTriggerEvents,
      toPayload: dependencyChangeToPayload,
    });
    const onEntityChanged = entityPoint.onEntityChanged;
    // The propagation cursor is internal bookkeeping (§5): derived
    // per-system state is reachable via the `health` entity, not this table.
    entityPoint.declareNonReactiveState({
      table: "dependency_derived_states",
      reason: "bookkeeping",
      note: "Propagation cursor for downstream impact evaluation. Derived per-system state is reachable via the health entity.",
    });

    // ─── GitOps Entity Kind Registration ─────────────────────────────
    let gitopsService: DependencyService | undefined;
    const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
    registerDependencyGitOpsKinds({
      kindRegistry,
      getService: () => {
        if (!gitopsService)
          throw new Error("DependencyService not initialized");
        return gitopsService;
      },
    });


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
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        signalService: coreServices.signalService,
        resourceResolverRegistry: coreServices.resourceResolverRegistry,
      },
      init: async ({
        logger,
        database,
        rpc,
        rpcClient,
        signalService: rawSignalService,
        resourceResolverRegistry,
      }) => {
        logger.debug("🔧 Initializing Dependency Backend...");
        // Team access inheritance: an edge follows BOTH systems it connects.
        // Configuration kind: anyone with a role on either system may read it,
        // but changing it needs the Editor role on the source AND the target.
        // A private system hides its edges from global readers; an edge between
        // two private systems is private.
        const announceLinksChanged = () =>
          resourceResolverRegistry.inheritance.linksChanged({
            childType: dependencyResourceTypes.dependency,
          });
        const signalService = notifyingSignals(rawSignalService);

        const catalogClient = rpcClient.forPlugin(CatalogApi);
        const healthCheckClient = rpcClient.forPlugin(HealthCheckApi);

        const service = new DependencyService(
          database as SafeDatabase<typeof schema>,
          { onLinksChanged: announceLinksChanged },
        );
        gitopsService = service;
        resourceResolverRegistry.inheritance.register({
          childType: dependencyResourceTypes.dependency,
          parentType: catalogResourceTypes.system,
          kind: "configuration",
          parentsOf: ({ childIds }) => service.listSystemIdsByDependency(childIds),
          childrenOf: ({ parentIds }) =>
            service.listDependencyIdsBySystems(parentIds),
        });
        // Publish the service for the PLUGIN-BACKED entity `read` accessor
        // (defined in register()). Mutations only run from here onward.
        dependencyServiceRef = service;
        const warningService = new WarningEvaluationService();

        const router = createRouter({
          service,
          warningService,
          signalService,
          catalogClient,
          healthCheckClient,
          logger,
          getDependencyEntity: () => dependencyEntity,
        });
        rpc.registerRouter(router, dependencyContract);

        // Contribute dependency warnings to triage (Home + the AI
        // `system.issues` tool): one issue per affected upstream, evaluated
        // globally from the shared `dependencies` table (identical on every
        // pod). Triage gates them on `dependency.read`.
        env.getExtensionPoint(triageIssuesExtensionPoint).contribute(
          createDependencyTriageSource({
            service,
            warningService,
            catalogClient,
            healthCheckClient,
            logger,
            notifier: triageNotifier,
          }),
          pluginMetadata,
        );

        // System hub: who depends on this system, transitively, and how they
        // are doing. Names and statuses are trusted lookups for the walked ids
        // only; the contributor filters them to the caller's readable systems.
        env.getExtensionPoint(systemHubExtensionPoint).contribute(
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
          pluginMetadata,
        );

        // Register the "Dependency map" navigation command in the command
        // palette so the sidebar destination is reachable from Cmd+K.
        registerSearchProvider({
          pluginMetadata,
          commands: [
            {
              id: "map",
              title: "Dependency map",
              subtitle: "View the full system-topology graph",
              iconName: "GitBranch",
              route: resolveRoute(dependencyRoutes.routes.map),
              requiredAccessRules: [dependencyAccess.dependency.read],
            },
          ],
        });

        logger.debug("✅ Dependency Backend initialized.");
      },
      afterPluginsReady: async ({
        database,
        rpcClient,
        logger,
        emitHook,
        signalService: rawSignalService,
        resourceResolverRegistry,
      }) => {
        const signalService = notifyingSignals(rawSignalService);
        // Bound callback that fires `dependency.impact_propagated`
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
        }) => emitHook(dependencyHooks.impactPropagated, event);
        const typedDb = database as SafeDatabase<typeof schema>;
        const service = new DependencyService(typedDb, {
          onLinksChanged: () =>
            resourceResolverRegistry.inheritance.linksChanged({
              childType: dependencyResourceTypes.dependency,
            }),
        });
        const warningService = new WarningEvaluationService();

        // Register automation actions now that `emitHook` is available.
        const automationActions = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        for (const action of createDependencyActions({
          service,
          emitHook,
          getDependencyEntity: () => dependencyEntity,
        })) {
          automationActions.registerAction(action, pluginMetadata);
        }

        const catalogClient = rpcClient.forPlugin(CatalogApi);
        const healthCheckClient = rpcClient.forPlugin(HealthCheckApi);
        const maintenanceClient = rpcClient.forPlugin(MaintenanceApi);
        const incidentClient = rpcClient.forPlugin(IncidentApi);
        const notificationClient = rpcClient.forPlugin(NotificationApi);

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
            await service.removeSystemDependencies(systemId);
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "dependency-system-cleanup",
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
            });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "dependency-notification-evaluator",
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
            });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "dependency-notification-recovery",
          },
        });

        logger.debug("✅ Dependency Backend afterPluginsReady complete.");
      },
    });
  },
});

// Re-export hooks for other plugins to use
export { dependencyHooks } from "./hooks";
