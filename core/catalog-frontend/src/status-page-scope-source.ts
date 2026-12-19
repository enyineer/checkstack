import type {
  StatusPageScopeOptions,
  StatusPageScopeSourceMetadata,
} from "@checkstack/status-page-common";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";

/**
 * Supplies the status-page builder's scope pickers (systems, groups with their
 * member systems, environments) from the catalog, read as the signed-in user.
 * Contributed through the platform-owned `StatusPageScopeSourceSlot`, so
 * status-page-frontend never imports the catalog.
 */
export const loadCatalogStatusPageScope: StatusPageScopeSourceMetadata["loadScopeOptions"] =
  async ({ rpcApi }): Promise<StatusPageScopeOptions> => {
    const catalog = rpcApi.forPlugin(CatalogApi);
    const [{ systems }, groups, environments] = await Promise.all([
      catalog.listSystems({}),
      catalog.listGroups({}),
      catalog.listEnvironments({}),
    ]);
    return {
      // A caller may put a system on a page only when they can manage it.
      systemAccess: {
        accessRule: catalogAccess.system.manage,
        objectType: catalogResourceTypes.system,
      },
      systems: systems.map((system) => ({ id: system.id, name: system.name })),
      groups: groups.map((group) => ({
        id: group.id,
        name: group.name,
        systemIds: group.systemIds,
      })),
      environments: environments.map((environment) => ({
        id: environment.id,
        name: environment.name,
      })),
    };
  };
