import {
  accessApiRef,
  extensionScope,
  useApi,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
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
import { addDependencyHref } from "./system-hub.logic";
import { dependencyMapGate } from "./gates";

const ext = extensionScope(pluginMetadata);


/**
 * "Add dependency": the call to action of the Dependencies tab's empty state.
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
    label: "Add dependency",
    href: addDependencyHref({ systemId: system.id }),
  };
}

const addDependencyAction = ext.metadata(SystemActionsSlot, {
  id: "system-action.add-dependency",
  metadata: {
    placement: "menu",
    priority: 8,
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
    load: () =>
      import("./components/DependsOnRailSection").then((m) => ({
        default: m.DependsOnRailSection,
      })),
    metadata: { order: 20, title: "Depends on" },
  }),
];
