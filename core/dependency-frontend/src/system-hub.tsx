import {
  accessApiRef,
  extensionScope,
  useApi,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  CatalogApi,
  SystemActionsSlot,
  SystemRailSectionsSlot,
  SystemTabIds,
  defineSystemTab,
  type System,
  type SystemActionState,
  type SystemSituation,
} from "@checkstack/catalog-common";
import {
  DependencyApi,
  dependencyRoutes,
  pluginMetadata,
} from "@checkstack/dependency-common";
import { AuthApi } from "@checkstack/auth-common";
import { GitOpsApi } from "@checkstack/gitops-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { TriageApi } from "@checkstack/triage-common";
import { addDependencyHref } from "./system-hub.logic";
import { dependencyMapGate } from "./gates";

const ext = extensionScope({ plugin: pluginMetadata });


/**
 * "New dependency": the call to action of the Dependencies tab's empty state.
 * Shown to who may create a dependency (the create procedure's own verdict).
 */
function useAddDependencyAction({
  system,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useProcedureAccess(
    DependencyApi.contract.createDependency,
  );
  return {
    visible: allowed,
    label: "New dependency",
    href: addDependencyHref({ systemId: system.id }),
  };
}

const addDependencyAction = ext.metadata(SystemActionsSlot, {
  id: "system-action.add-dependency",
  metadata: {
    placement: "menu",
    order: 8,
    group: "manage",
    useAction: useAddDependencyAction,
  },
});

/** Every system hub contribution of the dependency plugin. */
export const dependencySystemHubExtensions = [
  // Badge: the system's edges in both directions. Same query (and key) the
  // read-only panel issues; the gate is derived from that procedure.
  defineSystemTab({
    scope: ext,
    extensionId: "system-tab.dependencies",
    id: SystemTabIds.dependencies,
    label: "Dependencies",
    order: 70,
    configurable: true,
    emptyState: {
      title: "No dependencies yet",
      description:
        "Dependencies say which systems this one relies on, so an outage upstream shows up here and downstream. Add the first one to map its impact.",
      action: addDependencyAction,
    },
    // Enrichment of the body (neighbour names, live dots, the manager's
    // editor: GitOps locks, the target picker, scope options). Each falls back
    // to a neutral value, so the tab renders without them.
    optionalReads: [
      CatalogApi.contract.listSystems,
      CatalogApi.contract.listSystemEnvironments,
      HealthCheckApi.contract.getBulkSystemHealthStatus,
      TriageApi.contract.getIssues,
      HealthCheckApi.contract.getSystemAssociations,
      AuthApi.contract.pickResources,
      GitOpsApi.contract.getProvenance,
      GitOpsApi.contract.listSyncedProvenance,
    ],
    source: {
      api: DependencyApi,
      procedure: "listSystemDependencies",
      input: ({ systemId }) => ({ systemId, direction: "both" as const }),
      state: ({ data }) => ({ count: data?.dependencies.length ?? 0 }),
    },
    load: () =>
      import("./components/SystemDependenciesTab").then((m) => ({
        default: m.SystemDependenciesTab,
      })),
    globalLink: () => ({
      href: resolveRoute(dependencyRoutes.routes.map),
      label: "Dependency map",
      gate: dependencyMapGate,
    }),
  }),
  addDependencyAction,
  ext.slot(SystemRailSectionsSlot, {
    id: "system-rail.depends-on",
    // The upstream edges are the section; names and statuses are enrichment.
    reads: [DependencyApi.contract.listSystemDependencies],
    optionalReads: [
      CatalogApi.contract.listSystems,
      HealthCheckApi.contract.getBulkSystemHealthStatus,
      TriageApi.contract.getIssues,
    ],
    load: () =>
      import("./components/DependsOnRailSection").then((m) => ({
        default: m.DependsOnRailSection,
      })),
    metadata: { order: 20, title: "Depends on" },
  }),
];
