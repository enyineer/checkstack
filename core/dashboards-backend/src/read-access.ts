import {
  filterCatalogIdsForCaller,
  type CatalogAccessAuth,
  type CatalogAccessCaller,
} from "@checkstack/catalog-common";
import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import {
  dashboardsAccess,
  dashboardsResourceTypes,
  pluginMetadata,
  type DashboardVisibility,
} from "@checkstack/dashboards-common";

/** The caller facts a visibility decision needs. */
export interface DashboardViewer {
  kind: "service" | "user" | "application" | "anonymous";
  /** Holds `dashboards.dashboard.read` (or `*`). */
  hasReadRule: boolean;
  /** Holds `dashboards.dashboard.manage` (or `*`): sees every dashboard. */
  hasManageRule: boolean;
  /** Holds `dashboards.published.read` (anonymous public viewing). */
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
 * - `public`: the above plus anonymous visitors with the published rule.
 *
 * The catalog-system check (when the dashboard has a system) is applied on top
 * by {@link filterDashboardsForCaller}.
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
      return signedInReader || (viewer.kind === "anonymous" && viewer.hasPublishedRule);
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
  const readRule = qualifyAccessRuleId(pluginMetadata, dashboardsAccess.dashboard.read);
  const manageRule = qualifyAccessRuleId(pluginMetadata, dashboardsAccess.dashboard.manage);
  const publishedRule = qualifyAccessRuleId(pluginMetadata, dashboardsAccess.published);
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
  return {
    kind: user.type === "user" ? "user" : "application",
    hasReadRule: has(readRule),
    hasManageRule: has(manageRule),
    hasPublishedRule: has(publishedRule),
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
  try {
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
  } catch {
    return new Set();
  }
}

type VisibleRow = {
  id: string;
  systemId: string | null;
  visibility: DashboardVisibility;
  visibleRoleIds: readonly string[];
};

/**
 * Narrow dashboards (or summaries) to those the caller may view: allowed by
 * {@link canViewDashboard} AND, for a system dashboard, on a catalog system the
 * caller can read (so dashboards of team-private systems never leak). Global
 * dashboards need no system check. Fails closed.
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
  const [viewer, granted, systems] = await Promise.all([
    toDashboardViewer({ user, auth }),
    grantedDashboardIds({ user, auth, ids: rows.map((r) => r.id) }),
    filterCatalogIdsForCaller({
      user,
      auth,
      kind: "system",
      ids: rows.flatMap((r) => (r.systemId === null ? [] : [r.systemId])),
    }),
  ]);
  return rows.filter(
    (r) =>
      (r.systemId === null || systems.has(r.systemId)) &&
      canViewDashboard({ viewer, dashboard: r, hasTeamGrant: granted.has(r.id) }),
  );
}

/**
 * Pick the caller's home dashboard: their own choice when they can still view
 * it, else the organization-wide one when viewable, else none (the built-in
 * default). `readable` holds the subset of the two choices that passed
 * {@link filterDashboardsForCaller}. Pinned by `read-access.test.ts`.
 */
export function resolveHomeDashboard<T extends { id: string }>({
  userChoiceId,
  globalChoiceId,
  readable,
}: {
  userChoiceId: string | null;
  globalChoiceId: string | null;
  readable: T[];
}): { source: "user" | "global" | "default"; dashboard: T | null } {
  const byId = new Map(readable.map((d) => [d.id, d]));
  const mine = userChoiceId ? byId.get(userChoiceId) : undefined;
  if (mine) return { source: "user", dashboard: mine };
  const org = globalChoiceId ? byId.get(globalChoiceId) : undefined;
  if (org) return { source: "global", dashboard: org };
  return { source: "default", dashboard: null };
}
