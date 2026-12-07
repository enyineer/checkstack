import {
  IA_LEVEL1,
  IA_SETTINGS,
  IA_SETTINGS_SECTIONS,
  type AccessRule,
} from "@checkstack/common";
import {
  isNavEntryVisible,
  listedAncestorOf,
  matchRouteId,
  type IaTree,
  type ManageCapability,
} from "@checkstack/frontend-api";

/**
 * Sidebar section order, derived from the IA: the level-1 nodes (Home has no
 * listed children; it is the shell's own top entry), then the settings
 * sections, then Settings itself (unlisted children of the root).
 */
export const IA_GROUP_ORDER: readonly string[] = [
  ...IA_LEVEL1.map((node) => node.id),
  ...IA_SETTINGS_SECTIONS.map((section) => section.id),
  IA_SETTINGS.id,
];

/**
 * The nav-entry fields the sidebar filtering/grouping reads. Kept structural so
 * this logic is pure and unit-testable without the registry or React.
 */
export interface NavLike {
  /** The IA node the entry sits under (`ia.parent`). */
  group: string;
  label: string;
  order: number;
  /** Static access rule gating visibility (effective rule from the registry). */
  accessRule?: AccessRule;
  /**
   * Team-capability gate (effective from the registry). When present, the entry
   * is shown if `accessRule` is satisfied OR the user can create/manage the
   * declared type (or its parent) via a team - i.e. its `objectType`/`parentType`
   * appears in `manageableTypes`.
   */
  manageCapability?: ManageCapability;
  /** Dynamic predicate; both this AND `accessRule` must pass to show the entry. */
  isVisible?: (context: {
    accessRules: string[];
    isAuthenticated: boolean;
    /** True when the user is a member or manager of at least one team. */
    isInAnyTeam: boolean;
  }) => boolean;
}

/** One rendered sidebar section: a group label and its visible entries. */
export interface NavGroupOf<R> {
  group: string;
  items: R[];
  /**
   * True when the group has exactly one visible entry. The sidebar renders
   * these as flat top-level items (no group header) to cut visual chrome for
   * single-item sections (e.g. Automation).
   */
  flat: boolean;
}

/**
 * Filter routes to the ones the current user may see, group them by section, and
 * order both groups and items. A route is visible when:
 *  - it declares `nav`, AND
 *  - its `accessRule` (if any) is satisfied by the user's access rules, AND
 *  - its `isVisible` predicate (if any) returns true.
 *
 * Crucially, groups are built ONLY from visible routes, so a section whose every
 * entry is filtered out is not returned at all - e.g. the Infrastructure entry
 * disappears for a user who can read none of its tabs. Pure: no registry, no
 * hooks, no DOM.
 */
export function selectNavGroups<R extends { nav?: NavLike }>({
  routes,
  accessRules,
  isAuthenticated,
  groupOrder,
  manageableTypes = new Set<string>(),
  isInAnyTeam = false,
}: {
  routes: R[];
  accessRules: string[];
  isAuthenticated: boolean;
  groupOrder: readonly string[];
  /**
   * Resource types the user can create/manage-any of via a team grant. Lets an
   * entry with a `manageCapability` show for a team-scoped user who holds no
   * global rule. Empty set (the default) reduces to pure global-rule gating.
   */
  manageableTypes?: Set<string>;
  /**
   * Whether the user is a member or manager of at least one team. Passed to each
   * entry's `isVisible` predicate so a surface (e.g. the Teams page) can appear
   * for a team-scoped user who holds no global rule. Defaults to false.
   */
  isInAnyTeam?: boolean;
}): Array<NavGroupOf<R & { nav: NavLike }>> {
  const visible = routes.filter(
    (route): route is R & { nav: NavLike } =>
      route.nav !== undefined &&
      isNavEntryVisible({
        nav: route.nav,
        accessRules,
        isAuthenticated,
        isInAnyTeam,
        manageableTypes,
      }),
  );

  const byGroup = new Map<string, Array<R & { nav: NavLike }>>();
  for (const route of visible) {
    const list = byGroup.get(route.nav.group);
    if (list) list.push(route);
    else byGroup.set(route.nav.group, [route]);
  }

  const orderOf = (group: string): number => {
    const index = groupOrder.indexOf(group);
    return index === -1 ? groupOrder.length : index;
  };

  return [...byGroup.entries()]
    .toSorted(([a], [b]) => orderOf(a) - orderOf(b) || a.localeCompare(b))
    .map(([group, items]) => {
      const sorted = items.toSorted(
        (a, b) =>
          a.nav.order - b.nav.order || a.nav.label.localeCompare(b.nav.label),
      );
      return { group, items: sorted, flat: sorted.length === 1 };
    });
}

/**
 * The ONE sidebar entry to highlight for `pathname`, by IA rather than by URL
 * prefix: match the route the URL renders, then walk its IA ancestors
 * (`parentRoute` chain) to the nearest LISTED route the user can see. So a
 * system's health check page highlights Systems, `/health-checks/runs`
 * highlights Health checks, and a page whose URL shares no prefix with its
 * entry still highlights it. Returns undefined when the URL matches no route
 * (e.g. Home, or a legacy URL about to redirect) or no visible ancestor is
 * listed. Pure.
 */
export function selectActiveNavRouteId({
  pathname,
  routes,
  tree,
  visibleNavIds,
}: {
  pathname: string;
  /** Every registered route (id + absolute path). */
  routes: readonly { id: string; path: string }[];
  tree: IaTree;
  /** Ids of the entries currently rendered in the sidebar. */
  visibleNavIds: ReadonlySet<string>;
}): string | undefined {
  const match = matchRouteId({ pathname, routes });
  if (match === undefined) return undefined;
  return listedAncestorOf({
    tree,
    routeId: match.routeId,
    visible: visibleNavIds,
  });
}

/**
 * Persisted per-group collapse choices: `true` = the user collapsed it,
 * `false` = the user expanded it. Groups absent from the map follow their
 * default (see `isGroupCollapsed`).
 */
export type GroupCollapseOverrides = Record<string, boolean>;

/** Parse persisted overrides defensively (bad JSON / wrong shape -> empty). */
export function parseGroupCollapseOverrides(
  raw: string | null | undefined,
): GroupCollapseOverrides {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const result: GroupCollapseOverrides = {};
    for (const [group, value] of Object.entries(parsed)) {
      if (typeof value === "boolean") result[group] = value;
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Whether a headed group renders collapsed. An explicit user choice always
 * wins. Without one, the group containing the active page is expanded (so the
 * highlighted entry is visible), and otherwise the group follows its default
 * (admin sections start collapsed).
 */
export function isGroupCollapsed({
  group,
  overrides,
  collapsedByDefault,
  activeGroup,
}: {
  group: string;
  overrides: GroupCollapseOverrides;
  collapsedByDefault: ReadonlySet<string>;
  activeGroup: string | undefined;
}): boolean {
  const explicit = overrides[group];
  if (explicit !== undefined) return explicit;
  if (group === activeGroup) return false;
  return collapsedByDefault.has(group);
}
