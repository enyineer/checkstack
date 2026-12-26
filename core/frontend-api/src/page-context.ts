/**
 * Page context: what the current page is, as the shell knows it from the IA.
 * Pages refine it (a breadcrumb label like the system's name, the objects the
 * page shows) and shell features read it (breadcrumbs, Recent, the Assistant
 * panel). The shell provides the context; these hooks are no-ops outside it.
 */
import type { Gate } from "@checkstack/common";
import { createRegisteredContext } from "./registered-context";
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
} from "react";

/** An object the current page is about. */
export interface PageSubject {
  resourceType: string;
  id: string;
  label?: string;
  /**
   * One short line on the object's current state ("down since 13:48 · INC-208
   * investigating · 1 SLO missed"), as the page shows it. The Assistant
   * receives it as a hint and must confirm with its tools before relying on it.
   */
  summary?: string;
}

/** The page above the current one. */
export interface ParentPage {
  label: string;
  to: string;
  /** Who may open it. Undefined for a landing page, which anybody may open. */
  gate?: Gate;
}

/** The current page, as shell features read it. */
export interface PageContextValue {
  /** Registered route id, undefined on shell pages (Home, landings). */
  routeId: string | undefined;
  /** Current pathname. */
  path: string;
  /** Route params of the current match. */
  params: Record<string, string>;
  /** Breadcrumb labels, root first (dynamic labels applied). */
  trail: string[];
  /**
   * The nearest page above this one that has an address, from the breadcrumbs.
   * Undefined on a page at the top. `AccessDenied` leads back to it.
   */
  parentPage?: ParentPage;
  /** Objects the page declared with {@link useDeclarePageSubjects}. */
  subjects: PageSubject[];
  /**
   * False while the page shows "not found" or "no access" instead of its
   * content. The shell then offers nothing that needs the object: no
   * freshness, no star, no entry under Recent.
   */
  hasContent: boolean;
}

/** A breadcrumb a page inserts right after the IA root crumb ("Systems"). */
export interface PageCrumb {
  label: string;
  /** Link target; omit for plain text. */
  to?: string;
  /**
   * Further targets the crumb stands for (a system in several groups): the
   * shell shows a "+N" menu after the crumb listing them.
   */
  more?: Array<{ label: string; to: string }>;
}

/** The writer side the shell provides next to the value. */
export interface PageContextController {
  value: PageContextValue;
  /** Set (or clear with `undefined`) the dynamic label of a route's crumb. */
  setRouteLabel: (params: { routeId: string; label: string | undefined }) => void;
  /** Set (or clear) the crumbs one component inserts before the current page. */
  setInsertedCrumbs: (params: {
    ownerId: string;
    crumbs: PageCrumb[] | undefined;
  }) => void;
  /** Set (or clear) the subjects one component declares. */
  setSubjects: (params: {
    ownerId: string;
    subjects: PageSubject[] | undefined;
  }) => void;
  /** Say (or take back) that the page has no content to show. */
  setWithoutContent: (params: { ownerId: string; active: boolean }) => void;
}

export const PageContextContext = createRegisteredContext<
  PageContextController | undefined
>("frontend-api.PageContextContext");

const EMPTY_PAGE_CONTEXT: PageContextValue = {
  routeId: undefined,
  path: "/",
  params: {},
  trail: [],
  subjects: [],
  hasContent: true,
};

/** The current page's context (an empty one outside the shell). */
export function usePageContext(): PageContextValue {
  return useContext(PageContextContext)?.value ?? EMPTY_PAGE_CONTEXT;
}

/**
 * Give a crumb a runtime label, e.g. the system's name on a system page:
 * `useBreadcrumbLabel({ routeId: "catalog.systemDetail", label: system?.name })`.
 * The static `ia.label` shows until the label is known.
 */
export function useBreadcrumbLabel({
  routeId,
  label,
}: {
  routeId: string;
  label: string | undefined;
}): void {
  const setRouteLabel = useContext(PageContextContext)?.setRouteLabel;
  useEffect(() => {
    if (!setRouteLabel || label === undefined) return;
    setRouteLabel({ routeId, label });
    return () => setRouteLabel({ routeId, label: undefined });
  }, [setRouteLabel, routeId, label]);
}

/**
 * Insert crumbs right after the IA root crumb, e.g. the group a system
 * belongs to: Systems > Payments > checkout-api (also on deeper routes:
 * Systems > Payments > checkout-api > Health check). Pass an empty array
 * for no extra crumb.
 */
export function useBreadcrumbInsert({ crumbs }: { crumbs: PageCrumb[] }): void {
  const setInsertedCrumbs = useContext(PageContextContext)?.setInsertedCrumbs;
  const ownerId = useId();
  const serialized = JSON.stringify(crumbs);
  useEffect(() => {
    if (!setInsertedCrumbs) return;
    setInsertedCrumbs({
      ownerId,
      crumbs: JSON.parse(serialized) as PageCrumb[],
    });
    return () => setInsertedCrumbs({ ownerId, crumbs: undefined });
  }, [setInsertedCrumbs, ownerId, serialized]);
}

/** Declare the objects this page shows (read by page-aware features). */
export function useDeclarePageSubjects(subjects: PageSubject[]): void {
  const setSubjects = useContext(PageContextContext)?.setSubjects;
  const ownerId = useId();
  const serialized = JSON.stringify(subjects);
  useEffect(() => {
    if (!setSubjects) return;
    setSubjects({
      ownerId,
      subjects: JSON.parse(serialized) as PageSubject[],
    });
    return () => setSubjects({ ownerId, subjects: undefined });
  }, [setSubjects, ownerId, serialized]);
}

/**
 * Tell the shell that this page shows no content of its own (see
 * {@link PageContextValue.hasContent}). `NotFound` and `AccessDenied` call it;
 * a page needs it only when it draws such a state by hand.
 */
export function useDeclarePageWithoutContent(): void {
  const setWithoutContent = useContext(PageContextContext)?.setWithoutContent;
  const ownerId = useId();
  // Layout effect: the shell never paints a frame with a star and a "Live"
  // next to "not found".
  useLayoutEffect(() => {
    if (!setWithoutContent) return;
    setWithoutContent({ ownerId, active: true });
    return () => setWithoutContent({ ownerId, active: false });
  }, [setWithoutContent, ownerId]);
}

/** Origin a cross-area link carries in history state ("Back to <label>"). */
export interface NavigationOrigin {
  label: string;
  href: string;
}

/** History state shape the shell reads for its "Back to" link. */
export interface OriginHistoryState {
  origin?: NavigationOrigin;
}

/** Read a {@link NavigationOrigin} from an unknown history state value. */
export function readNavigationOrigin(
  state: unknown,
): NavigationOrigin | undefined {
  if (typeof state !== "object" || state === null) return undefined;
  const origin = (state as OriginHistoryState).origin;
  if (
    typeof origin === "object" &&
    origin !== null &&
    typeof origin.label === "string" &&
    typeof origin.href === "string" &&
    origin.href.startsWith("/") &&
    !origin.href.startsWith("//")
  ) {
    return { label: origin.label, href: origin.href };
  }
  return undefined;
}

/**
 * Link props for a jump into another area that should offer a way back:
 * `<Link {...crossAreaLink("/signals")}>`. The target page shows
 * "Back to <current page>".
 */
export function useCrossAreaLink(): (to: string) => {
  to: string;
  state: OriginHistoryState;
} {
  const page = usePageContext();
  const label = page.trail.at(-1) ?? "previous page";
  const href = page.path;
  return useMemo(
    () => (to: string) => ({ to, state: { origin: { label, href } } }),
    [label, href],
  );
}
