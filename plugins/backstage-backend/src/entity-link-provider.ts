import { CatalogApi } from "@checkstack/catalog-common";
import type { EntityLinkProvider } from "@checkstack/embed-backend";

import { buildEntityLinkResolution, canonicalEntityRef } from "./service";
import type { BackstageLinkStore } from "./store";

/**
 * The Backstage entity-link provider for `embed.resolveEntityLinks`.
 *
 * It reads the caller's readable systems AS the caller (the user-scoped client),
 * then turns the stored component-to-system links plus name suggestions into
 * links scoped to what the caller may read (v5: "suggestions only show systems
 * you can read"). The embed platform owns the procedure and stays ignorant of
 * Backstage; this provider is the glue.
 */
export function createBackstageEntityLinkProvider({
  store,
}: {
  store: BackstageLinkStore;
}): EntityLinkProvider {
  return {
    id: "backstage",
    async resolve({ entityRefs, userClient }) {
      const canonicalRefs = entityRefs.map((ref) => canonicalEntityRef({ entityRef: ref }));
      const { systems } = await userClient.forPlugin(CatalogApi).listSystems();
      const stored = await store.listForEntities(canonicalRefs);
      return buildEntityLinkResolution({
        entityRefs: canonicalRefs,
        storedLinks: stored,
        systems: systems.map((system) => ({ id: system.id, name: system.name })),
      });
    },
  };
}
