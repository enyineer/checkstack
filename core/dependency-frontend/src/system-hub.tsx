import {
  accessApiRef,
  createSlotExtension,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemActionsSlot,
  SystemRailSectionsSlot,
  SystemTabIds,
  SystemTabsSlot,
  type System,
  type SystemActionState,
  type SystemSituation,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import {
  DependencyApi,
  dependencyAccess,
  dependencyRoutes,
} from "@checkstack/dependency-common";
import { addDependencyHref } from "./system-hub.logic";

/**
 * Dependencies tab badge: the system's edges in both directions. Same query
 * (and key) the read-only panel issues. Readable by map readers and by
 * managers of THIS system (mirrors the panel's gate).
 */
function useDependenciesTabState({
  systemId,
  canManageSystem,
}: SystemTabStateInput): SystemTabState {
  const accessApi = useApi(accessApiRef);
  const { allowed: hasMapAccess } = accessApi.useAccess(dependencyAccess.map);
  const allowed = hasMapAccess || canManageSystem;
  const client = usePluginClient(DependencyApi);
  const { data, isLoading } = client.listSystemDependencies.useQuery(
    { systemId, direction: "both" },
    { enabled: allowed },
  );
  const count = data?.dependencies.length ?? 0;
  return {
    visible: allowed && count > 0,
    count,
    loading: allowed && isLoading,
  };
}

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

/** Every system hub contribution of the dependency plugin. */
export const dependencySystemHubExtensions = [
  createSlotExtension(SystemTabsSlot, {
    id: "dependency.system-tab.dependencies",
    load: () =>
      import("./components/SystemDependenciesTab").then((m) => ({
        default: m.SystemDependenciesTab,
      })),
    metadata: {
      id: SystemTabIds.dependencies,
      label: "Dependencies",
      order: 70,
      configurable: true,
      emptyState: {
        title: "No dependencies yet",
        description:
          "Dependencies say which systems this one relies on, so an outage upstream shows up here and downstream. Add the first one to map its impact.",
        actionId: "dependency.system-action.add-dependency",
      },
      useTabState: useDependenciesTabState,
      globalLink: () => ({
        href: resolveRoute(dependencyRoutes.routes.map),
        label: "Dependency map",
        accessRule: dependencyAccess.map,
      }),
    },
  }),
  createSlotExtension(SystemActionsSlot, {
    id: "dependency.system-action.add-dependency",
    component: () => null,
    metadata: {
      placement: "menu",
      priority: 8,
      group: "manage",
      useAction: useAddDependencyAction,
    },
  }),
  createSlotExtension(SystemRailSectionsSlot, {
    id: "dependency.system-rail.depends-on",
    load: () =>
      import("./components/DependsOnRailSection").then((m) => ({
        default: m.DependsOnRailSection,
      })),
    metadata: { order: 20, title: "Depends on" },
  }),
];
