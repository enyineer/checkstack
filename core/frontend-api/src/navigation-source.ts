import { sharedState } from "@checkstack/common";
/**
 * Navigation source: which surface a page navigation came from. A tiny,
 * generic in-browser marker the sidebar, breadcrumbs and command palette set
 * just before they navigate, so they never import the plugin that measures it
 * (dependency direction). The marker carries no identity and is consumed by
 * the first navigation after it; with no consumer it is a single assignment.
 */
export type NavigationSource =
  | "sidebar"
  | "commandPalette"
  | "breadcrumb"
  | "link"
  | "other";

/** A mark older than this belongs to a click that never navigated. */
export const NAVIGATION_SOURCE_MAX_AGE_MS = 3000;

const pending = sharedState<{
  mark: { source: NavigationSource; at: number } | undefined;
}>({ key: "frontend-api.navigationSource", create: () => ({ mark: undefined }) });

/** Remember where the navigation about to happen comes from. */
export function markNavigationSource({
  source,
  at = Date.now(),
}: {
  source: NavigationSource;
  at?: number;
}): void {
  pending.mark = { source, at };
}

/**
 * Take (and clear) the source of the navigation that just happened, or
 * `undefined` when nothing marked it recently.
 */
export function consumeNavigationSource({
  at = Date.now(),
}: { at?: number } = {}): NavigationSource | undefined {
  const { mark } = pending;
  pending.mark = undefined;
  if (mark === undefined) return undefined;
  if (at - mark.at > NAVIGATION_SOURCE_MAX_AGE_MS) return undefined;
  return mark.source;
}

/**
 * Mark `source` when a click landed on a link inside the surface (a click on
 * a collapse button or empty space is not a navigation). Use from an
 * `onClickCapture` handler on the surface's root element.
 */
export function markNavigationSourceFromClick({
  source,
  target,
}: {
  source: NavigationSource;
  target: EventTarget | null;
}): void {
  if (typeof Element === "undefined" || !(target instanceof Element)) return;
  if (target.closest("a[href]") === null) return;
  markNavigationSource({ source });
}
