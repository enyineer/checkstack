import type { BackstageLinkStore } from "./store";

/**
 * Reaction to a catalog system being deleted: drop every Backstage
 * component-to-system link (annotation, imported and ignored rows alike) that
 * pointed at it. `backstage_entity_links.system_id` is bare text with no FK into
 * the catalog schema, so nothing else removes the rows.
 *
 * Extracted from `index.ts` so it is unit-tested without booting the plugin;
 * `index.ts` subscribes it to the `catalog-system` entity tombstone in
 * `work-queue` mode (the cleanup is a write that must run once per cluster).
 */
export function createSystemDeletedCleanup({
  store,
}: {
  store: Pick<BackstageLinkStore, "removeForSystem">;
}): (props: { systemId: string }) => Promise<number> {
  return ({ systemId }) => store.removeForSystem(systemId);
}
