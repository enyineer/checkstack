import {
  CatalogApi,
  catalogRoutes,
  CATALOG_STORY_SYSTEM_KIND,
} from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import { storyLinkKey, type StoryLinkResolver } from "@checkstack/problems-common";

/**
 * Resolves problem-story links to systems: the system's current name and its
 * page. `listSystems` only returns systems the viewer may read, so a system
 * the viewer cannot read (or that is gone) resolves to null and the link is
 * hidden. Pure given the list.
 */
export function resolveSystemStoryLinks({
  links,
  systems,
}: {
  links: ReadonlyArray<{ kindId: string; resourceType: string; resourceId: string }>;
  systems: ReadonlyArray<{ id: string; name: string }>;
}): Awaited<ReturnType<StoryLinkResolver["resolve"]>> {
  const byId = new Map(systems.map((system) => [system.id, system]));
  return Object.fromEntries(
    links.map((link) => {
      const system =
        link.kindId === CATALOG_STORY_SYSTEM_KIND ? byId.get(link.resourceId) : undefined;
      return [
        storyLinkKey(link),
        system
          ? {
              name: system.name,
              href: resolveRoute(catalogRoutes.routes.systemDetail, { systemId: system.id }),
            }
          : null,
      ];
    }),
  );
}

/** The resolver of the `catalog` story-link namespace (see {@link CATALOG_STORY_NAMESPACE}). */
export const resolveCatalogStoryLinks: StoryLinkResolver["resolve"] = async ({ links, client }) => {
  const { systems } = await client(CatalogApi).listSystems.call({});
  return resolveSystemStoryLinks({ links, systems });
};
