import { resolveRoute } from "@checkstack/common";
import type {
  AutomationEntityLink,
  AutomationEntityLinkResolver,
  AutomationOptionsResolverContext,
  EntityRefKind,
} from "@checkstack/automation-common";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";

/** Links for the systems among `ids`, from the systems the caller can read. Pure. */
export function systemLinksFor({
  systems,
  ids,
}: {
  systems: ReadonlyArray<{ id: string; name: string }>;
  ids: readonly string[];
}): Record<string, AutomationEntityLink> {
  const wanted = new Set(ids);
  const links: Record<string, AutomationEntityLink> = {};
  for (const system of systems) {
    if (!wanted.has(system.id)) continue;
    links[system.id] = {
      label: system.name,
      href: resolveRoute(catalogRoutes.routes.systemDetail, {
        systemId: system.id,
      }),
    };
  }
  return links;
}

/**
 * Automation pages (platform) show system ids, e.g. an artifact's key, as the
 * system's name linking to its page. Catalog owns systems, so it supplies the
 * resolver to automation's `AutomationEntityLinkSlot`; the read runs as the
 * signed-in user, so only systems they can read get a name.
 */
export function buildCatalogEntityLinkResolvers({
  rpcApi,
}: AutomationOptionsResolverContext): Partial<
  Record<EntityRefKind, AutomationEntityLinkResolver>
> {
  return {
    "catalog.system": async (ids) => {
      const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
      return systemLinksFor({ systems, ids });
    },
  };
}
