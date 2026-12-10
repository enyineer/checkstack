import {
  accessApiRef,
  extensionScope,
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
  pluginMetadata,
} from "@checkstack/dependency-common";
import { addDependencyHref } from "./system-hub.logic";

const ext = extensionScope(pluginMetadata);


/**
 * Dependencies tab badge: the system's edges in both directions. Same query
 * (and key) the read-only panel issues. The gate is DERIVED from that
 * procedure (`dependency.dependency.read` on this system), so the tab shows
 * exactly when the backend would serve it - not by the unrelated map rule.
 */
function useDependenciesTabState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(DependencyApi);
  const { data, isLoading, allowed } =
    client.listSystemDependencies.useGatedQuery({
      systemId,
      direction: "both",
    });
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
  ext.slot(SystemTabsSlot, {
    id: "system-tab.dependencies",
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
        action: addDependencyAction,
      },
      useTabState: useDependenciesTabState,
      globalLink: () => ({
        href: resolveRoute(dependencyRoutes.routes.map),
        label: "Dependency map",
        accessRule: dependencyAccess.dependency.read,
      }),
    },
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
