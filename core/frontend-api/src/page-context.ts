/**
 * Page context: what the current page is, as the shell knows it from the IA.
 * Pages refine it (a breadcrumb label like the system's name, the objects the
 * page shows) and shell features read it (breadcrumbs, Recent, the Assistant
 * panel). The shell provides the context; these hooks are no-ops outside it.
 */
import { createContext, useContext, useEffect, useMemo } from "react";

/** An object the current page is about. */
export interface PageSubject {
  resourceType: string;
  id: string;
  label?: string;
  /**
   * One short line on the object's current state ("down since 13:48 · INC-208
   * investigating · 1 SLO breaching"), as the page shows it. The Assistant
   * receives it as a hint and must confirm with its tools before relying on it.
   */
  summary?: string;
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
  /** Objects the page declared with {@link useDeclarePageSubjects}. */
  subjects: PageSubject[];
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
}

export const PageContextContext = createContext<
  PageContextController | undefined
>(undefined);

const EMPTY_PAGE_CONTEXT: PageContextValue = {
  routeId: undefined,
  path: "/",
  params: {},
  trail: [],
  subjects: [],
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

let crumbOwnerSeq = 0;

/**
 * Insert crumbs right after the IA root crumb, e.g. the group a system
 * belongs to: Systems > Payments > checkout-api (also on deeper routes:
 * Systems > Payments > checkout-api > Health check). Pass an empty array
 * for no extra crumb.
 */
export function useBreadcrumbInsert({ crumbs }: { crumbs: PageCrumb[] }): void {
  const setInsertedCrumbs = useContext(PageContextContext)?.setInsertedCrumbs;
  const ownerId = useMemo(() => `crumbs-${++crumbOwnerSeq}`, []);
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

let subjectOwnerSeq = 0;

/** Declare the objects this page shows (read by page-aware features). */
export function useDeclarePageSubjects(subjects: PageSubject[]): void {
  const setSubjects = useContext(PageContextContext)?.setSubjects;
  const ownerId = useMemo(() => `subjects-${++subjectOwnerSeq}`, []);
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
