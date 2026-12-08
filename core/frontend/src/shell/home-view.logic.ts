/**
 * Pure view selection for Home (`/`). Views come from `HomeViewSlot`; the
 * shell renders one at a time. No React, so it is unit-tested directly.
 */

/** `?view=<id>` selects a Home view. */
export const HOME_VIEW_PARAM = "view";

/** localStorage key of the user's last chosen Home view (per browser). */
export const HOME_VIEW_STORAGE_KEY = "checkstack.home.view";

export interface HomeViewEntry {
  /** Stable id (URL + stored choice). */
  id: string;
  title: string;
  order: number;
  /** The slot extension id that renders it. */
  extensionId: string;
}

const compareIds = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

/**
 * The views in switch order: ascending `order`, then id. Views with a
 * duplicate id keep the first registered one.
 */
export function orderHomeViews({
  views,
}: {
  views: ReadonlyArray<{
    extensionId: string;
    id: string;
    title: string;
    order?: number;
  }>;
}): HomeViewEntry[] {
  const seen = new Set<string>();
  const entries: HomeViewEntry[] = [];
  for (const view of views) {
    if (view.id.length === 0 || seen.has(view.id)) continue;
    seen.add(view.id);
    entries.push({
      id: view.id,
      title: view.title,
      order: view.order ?? 0,
      extensionId: view.extensionId,
    });
  }
  return entries.toSorted((a, b) =>
    a.order === b.order ? compareIds(a.id, b.id) : a.order - b.order,
  );
}

/**
 * The view to render: the URL's `?view=` when it names an installed view,
 * else the stored choice when still installed, else the first view.
 * `undefined` when no view is installed.
 */
export function selectHomeView({
  views,
  requested,
  stored,
}: {
  views: readonly HomeViewEntry[];
  requested?: string | null;
  stored?: string | null;
}): HomeViewEntry | undefined {
  const byId = (id: string | null | undefined) =>
    id ? views.find((view) => view.id === id) : undefined;
  return byId(requested) ?? byId(stored) ?? views[0];
}
