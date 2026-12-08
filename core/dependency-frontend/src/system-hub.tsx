import {
  accessApiRef,
  createSlotExtension,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemRailSectionsSlot,
  SystemTabIds,
  SystemTabsSlot,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import {
  DependencyApi,
  dependencyAccess,
  dependencyRoutes,
} from "@checkstack/dependency-common";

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
  const { data, isLoading } = client.getDependencies.useQuery(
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
      useTabState: useDependenciesTabState,
      globalLink: () => ({
        href: resolveRoute(dependencyRoutes.routes.map),
        label: "Dependency map",
        accessRule: dependencyAccess.map,
      }),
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
