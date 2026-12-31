import {
  type CatalogAccessAuth,
  type CatalogAccessCaller,
} from "@checkstack/catalog-common";
import { isRuleGranted } from "@checkstack/common";
import {
  dashboardsAccess,
  dashboardsResourceTypes,
  type DashboardVisibility } from "@checkstack/dashboards-common";

/** The caller facts a visibility decision needs. */
export interface DashboardViewer {
  kind: "service" | "user" | "application" | "anonymous";
  /** Holds `dashboards.dashboard.read` (or `*`). */
  hasReadRule: boolean;
  /** Holds `dashboards.dashboard.manage` (or `*`): sees every dashboard. */
  hasManageRule: boolean;
  /**
   * May open public dashboards: holds `dashboards.published.read`, itself or
   * through the Anonymous role (a signed-out visitor could open them anyway).
   */
  hasPublishedRule: boolean;
  /** Role ids of a signed-in user. */
  roles: readonly string[];
}

/**
 * The single visibility decision for one dashboard, pinned by
 * `read-access.test.ts`. Teams with a grant (viewer/editor/owner) and holders
 * of the global manage rule always see it; everyone else is decided by the
 * dashboard's `visibility`:
 *
 * - `team`: nobody else.
 * - `authenticated`: signed-in users and applications with the read rule.
 * - `roles`: signed-in users with the read rule and one of `visibleRoleIds`.
 * - `public`: the above plus anyone with the published rule, signed in or not.
 *
 * Privacy through the dashboard's system (a dashboard of a team-private system
 * is hidden from anyone without a team role) is applied on top by
 * {@link filterDashboardsForCaller}, from the platform's inheritance decision.
 */
export function canViewDashboard({
  viewer,
  dashboard,
  hasTeamGrant,
}: {
  viewer: DashboardViewer;
  dashboard: { visibility: DashboardVisibility; visibleRoleIds: readonly string[] };
  hasTeamGrant: boolean;
}): boolean {
  if (viewer.kind === "service") return true;
  if (viewer.kind !== "anonymous" && (viewer.hasManageRule || hasTeamGrant)) {
    return true;
  }
  const signedInReader = viewer.kind !== "anonymous" && viewer.hasReadRule;
  switch (dashboard.visibility) {
    case "team": {
      return false;
    }
    case "authenticated": {
      return signedInReader;
    }
    case "roles": {
      return (
        signedInReader &&
        viewer.kind === "user" &&
        dashboard.visibleRoleIds.some((role) => viewer.roles.includes(role))
      );
    }
    case "public": {
      return signedInReader || viewer.hasPublishedRule;
    }
  }
}

/** A signed-in caller's role ids (the catalog caller type does not declare them). */
function rolesOf(user: object): string[] {
  const roles: unknown = "roles" in user ? user.roles : undefined;
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === "string") : [];
}

/** Derive the {@link DashboardViewer} facts of an RPC caller. */
export async function toDashboardViewer({
  user,
  auth,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
}): Promise<DashboardViewer> {
  const readRule = dashboardsAccess.dashboard.read.qualifiedId;
  const manageRule = dashboardsAccess.dashboard.manage.qualifiedId;
  const publishedRule = dashboardsAccess.published.qualifiedId;
  if (user?.type === "service") {
    return { kind: "service", hasReadRule: true, hasManageRule: true, hasPublishedRule: true, roles: [] };
  }
  if (!user) {
    const anon = await auth.getAnonymousAccessRules().catch(() => [] as string[]);
    return {
      kind: "anonymous",
      hasReadRule: false,
      hasManageRule: false,
      hasPublishedRule: isRuleGranted({ granted: anon, rule: publishedRule }),
      roles: [],
    };
  }
  const rules = user.accessRules ?? [];
  const has = (rule: string) => isRuleGranted({ granted: rules, rule });
  // Signing in never takes away what a signed-out visitor may open.
  const hasPublishedRule =
    has(publishedRule) ||
    isRuleGranted({
      granted: await auth.getAnonymousAccessRules(),
      rule: publishedRule,
    });
  return {
    kind: user.type === "user" ? "user" : "application",
    hasReadRule: has(readRule),
    hasManageRule: has(manageRule),
    hasPublishedRule,
    roles: rolesOf(user),
  };
}

/** Ids the caller holds a team grant on (grants only, no global path). */
async function grantedDashboardIds({
  user,
  auth,
  ids,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  ids: string[];
}): Promise<Set<string>> {
  if (!user || user.type === "service" || ids.length === 0) return new Set();
  return new Set(
    await auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType: dashboardsResourceTypes.dashboard,
      objectIds: [...new Set(ids)],
      action: "read",
      hasGlobalAccess: false,
    }),
  );
}

type VisibleRow = {
  id: string;
  systemId: string | null;
  visibility: DashboardVisibility;
  visibleRoleIds: readonly string[];
};

/**
 * Ids the platform lets the caller reach at all, ignoring the dashboard's own
 * `visibility`: the auth backend's decision for `dashboards.dashboard` read,
 * which already folds in the privacy of the dashboard's system (a dashboard of
 * a team-private system is closed to a global reader who holds no team role,
 * and to anonymous visitors). Registered as an inheritance edge, so there is no
 * per-plugin system-readability filter here. A signed-in caller without the
 * read rule also reaches the public rows a signed-out visitor reaches. An auth
 * error is thrown.
 */
async function platformReachableIds({
  user,
  auth,
  viewer,
  rows,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  viewer: DashboardViewer;
  rows: readonly VisibleRow[];
}): Promise<Set<string>> {
  const unique = [...new Set(rows.map((row) => row.id))];
  if (unique.length === 0 || viewer.kind === "service") return new Set(unique);
  if (!user) {
    return new Set(
      await auth.filterPublicObjectIds({
        objectType: dashboardsResourceTypes.dashboard,
        objectIds: unique,
      }),
    );
  }
  if (user.type === "service") return new Set(unique);
  const hasGlobalAccess = viewer.hasReadRule || viewer.hasManageRule;
  const publicIds = rows
    .filter((row) => row.visibility === "public")
    .map((row) => row.id);
  const [own, asVisitor] = await Promise.all([
    auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType: dashboardsResourceTypes.dashboard,
      objectIds: unique,
      action: "read",
      hasGlobalAccess,
    }),
    hasGlobalAccess || !viewer.hasPublishedRule || publicIds.length === 0
      ? []
      : auth.filterPublicObjectIds({
          objectType: dashboardsResourceTypes.dashboard,
          objectIds: publicIds,
        }),
  ]);
  return new Set([...own, ...asVisitor]);
}

/**
 * Narrow dashboards (or summaries) to those the caller may view: allowed by
 * {@link canViewDashboard} AND reachable in the platform's decision, which
 * hides dashboards of team-private systems (the dashboard inherits its system's
 * privacy). Global dashboards have no system and are only subject to their own
 * visibility. An auth error is thrown, never shown as "no dashboards".
 */
export async function filterDashboardsForCaller<T extends VisibleRow>({
  user,
  auth,
  rows,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  rows: T[];
}): Promise<T[]> {
  if (rows.length === 0) return rows;
  const ids = rows.map((r) => r.id);
  const [viewer, granted] = await Promise.all([
    toDashboardViewer({ user, auth }),
    grantedDashboardIds({ user, auth, ids }),
  ]);
  const reachable = await platformReachableIds({ user, auth, viewer, rows });
  return rows.filter(
    (r) =>
      reachable.has(r.id) &&
      canViewDashboard({ viewer, dashboard: r, hasTeamGrant: granted.has(r.id) }),
  );
}

/**
 * The dashboards on the caller's Home, in pin order: their own list when they
 * have one (an EMPTY own list wins too: they unpinned everything, so Home
 * shows no dashboard rather than the default), else the organization's
 * default pins, else none. `readable` holds the pinned dashboards that passed
 * {@link filterDashboardsForCaller}; any other pin is skipped. Pinned by
 * `read-access.test.ts`.
 */
export function resolveHomePins<T extends { id: string }>({
  userList,
  globalIds,
  readable,
}: {
  /** The user's own ordered pins; null when they never made a list. */
  userList: readonly string[] | null;
  /** The organization's default pins, ordered. */
  globalIds: readonly string[];
  readable: readonly T[];
}): { source: "user" | "global" | "none"; dashboards: T[]; globalDashboards: T[] } {
  const byId = new Map(readable.map((d) => [d.id, d]));
  const pick = (ids: readonly string[]): T[] =>
    ids.flatMap((id) => {
      const dashboard = byId.get(id);
      return dashboard ? [dashboard] : [];
    });
  const globalDashboards = pick(globalIds);
  if (userList !== null) {
    return { source: "user", dashboards: pick(userList), globalDashboards };
  }
  if (globalDashboards.length > 0) {
    return { source: "global", dashboards: globalDashboards, globalDashboards };
  }
  return { source: "none", dashboards: [], globalDashboards };
}

/**
 * The requested pin ids the caller may NOT pin: missing or not viewable
 * (`readable` is the subset that passed {@link filterDashboardsForCaller}).
 * Empty means the whole list may be pinned.
 */
export function unpinnableDashboardIds({
  requestedIds,
  readable,
}: {
  requestedIds: readonly string[];
  readable: readonly { id: string }[];
}): string[] {
  const ok = new Set(readable.map((d) => d.id));
  return [...new Set(requestedIds)].filter((id) => !ok.has(id));
}
