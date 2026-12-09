import { isAccessRuleSatisfied, type AccessRule } from "@checkstack/common";

/**
 * Pure view selection for Home (`/`). Views come from `HomeViewSlot`; the
 * shell renders one at a time. No React, so it is unit-tested directly.
 */

/** `?view=<id>` selects a Home view. */
export const HOME_VIEW_PARAM = "view";

export interface HomeViewEntry {
  /** Stable id (URL + stored choice). */
  id: string;
  title: string;
  order: number;
  /** The slot extension id that renders it. */
  extensionId: string;
  /** The rule needed to see the view; none means everyone may. */
  accessRule?: AccessRule;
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
    accessRule?: AccessRule;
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
      accessRule: view.accessRule,
    });
  }
  return entries.toSorted((a, b) =>
    a.order === b.order ? compareIds(a.id, b.id) : a.order - b.order,
  );
}

/**
 * The views the visitor may see: those without an `accessRule`, and those
 * whose rule one of `grantedRules` (the caller's effective rules, the
 * anonymous role's for a guest) satisfies.
 */
export function allowedHomeViews({
  views,
  grantedRules,
}: {
  views: readonly HomeViewEntry[];
  grantedRules: readonly string[];
}): HomeViewEntry[] {
  return views.filter(
    (view) =>
      view.accessRule === undefined ||
      isAccessRuleSatisfied([...grantedRules], view.accessRule),
  );
}

/**
 * The view to render: the URL's `?view=` when it names an installed view,
 * else the user's saved choice (server) when still installed, else the first
 * view.
 * `undefined` when no view is installed.
 */
export function selectHomeView({
  views,
  requested,
  saved,
}: {
  views: readonly HomeViewEntry[];
  requested?: string | null;
  saved?: string | null;
}): HomeViewEntry | undefined {
  const byId = (id: string | null | undefined) =>
    id ? views.find((view) => view.id === id) : undefined;
  return byId(requested) ?? byId(saved) ?? views[0];
}
