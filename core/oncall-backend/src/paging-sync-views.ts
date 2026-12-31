import { resolveText, unknownName } from "@checkstack/common";
import type { PageSyncLink } from "@checkstack/oncall-common";
import type { PagingSyncProviderRegistry } from "./paging-sync-providers";
import type { PagingSyncStore } from "./paging-sync-store";

/** Pure: how one target's deliveries of a page are going. */
export function syncStateOf({
  pending,
  failed,
}: {
  pending: number;
  failed: number;
}): PageSyncLink["state"] {
  if (failed > 0) return "failed";
  return pending > 0 ? "pending" : "synced";
}

/**
 * The paging-sync state of one page for its detail view: per target, where the
 * page lives externally and whether deliveries are caught up, waiting for a
 * retry, or gave up.
 */
export async function pageSyncLinks({
  store,
  providers,
  pageId,
}: {
  store: PagingSyncStore;
  providers: Pick<PagingSyncProviderRegistry, "get">;
  pageId: string;
}): Promise<PageSyncLink[]> {
  const states = await store.syncStateOfPage({ pageId });
  return states.map(({ target, link, pending, failed, lastError }) => {
    const provider = providers.get(target.providerId);
    return {
      targetId: target.id,
      targetName: target.name,
      providerLabel: provider
        ? resolveText(provider.definition.label)
        : unknownName({ thing: "provider" }),
      state: syncStateOf({ pending, failed }),
      externalId: link?.externalId ?? null,
      url: link?.externalUrl ?? null,
      lastError: pending > 0 || failed > 0 ? lastError : null,
    };
  });
}
