import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import type { AuthUser, AuthService } from "@checkstack/backend-api";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
  pluginMetadata,
} from "@checkstack/healthcheck-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";

/**
 * Authorization for the configuration-centric assignment reads
 * (`getConfigurationAssignments`, and the relaxed `getConfiguration`). Their
 * contract `access` is deliberately empty - the rule is an OR across TWO grant
 * planes (the platform verdict on the CONFIGURATION, or read access to an
 * assigned SYSTEM) that the middleware's instanceAccess modes cannot express -
 * so THIS module is the authorization for them. Sibling of `history-access.ts`,
 * which does the same for the run-history procs at manage level.
 *
 * The platform verdict on a configuration (`auth.check`) already includes team
 * inheritance: a role on ANY assigned system reads it, and a configuration
 * assigned only to private systems is hidden from a global reader without a
 * team role. So the verdict is always asked WITH the caller's global flag and
 * the privacy rule applies here exactly as on the list endpoints.
 */

const QUALIFIED_READ_RULE = qualifyAccessRuleId(
  pluginMetadata,
  healthCheckAccess.configuration.read,
);

/**
 * The parent (catalog.system) global rules. Follows the middleware's
 * parentScope convention: authorizing via a parent consults the parent's own
 * grants AND its global `{resourceType}.{action}` rule. Manage implies read.
 */
const QUALIFIED_SYSTEM_READ_RULE = `${catalogResourceTypes.system}.read`;

/** A user/application principal (the only kinds that can hold team grants). */
type GrantHolder = AuthUser & { type: "user" | "application" };

const isGrantHolder = (user: AuthUser): user is GrantHolder =>
  user.type === "user" || user.type === "application";

/**
 * Does the caller hold UNRESTRICTED configuration read access? True for
 * wildcard admins, global `configuration.read` OR `configuration.manage`
 * holders (manage implies read), and trusted services (same stance as the
 * middleware).
 */
export function hasGlobalConfigurationRead(
  user: AuthUser | undefined,
): boolean {
  if (!user) return false;
  if (user.type === "service") return true;
  const rules = user.accessRules ?? [];
  return isRuleGranted({ granted: rules, rule: QUALIFIED_READ_RULE });
}

/** The outcome of authorizing the assignment-row read for the caller. */
export type AssignmentRowScope =
  /** Every row is visible. */
  | { kind: "all" }
  /**
   * Restrict rows to the systems the caller may read (a system's team sees
   * which checks run on their system, not where else a shared check runs).
   */
  | { kind: "scoped"; systemIds: string[] }
  /** No verdict and no readable system: the read is forbidden. */
  | { kind: "forbidden" };

/**
 * Pure decision half of the row authorization: given the caller, the platform
 * read/manage verdicts on the configuration and the system ids the caller may
 * read, decide the row scope. Split from the S2S lookups so the branching is
 * unit-testable without an auth service.
 *
 * - Services, and a global configuration reader whose read verdict holds (so
 *   the configuration is not private to other teams), see every row.
 * - A team manager (direct, or Editor on every assigned system) sees every row:
 *   they already hold a role on each one.
 * - Any other reader sees only the rows of systems they may read, so a Viewer
 *   on one of two assigned systems does not learn about the other. The one
 *   exception is a direct grant with no readable system at all, which can only
 *   be a grant on the configuration itself: it sees every row.
 * - No verdict and no readable system is forbidden.
 */
export function resolveAssignmentRowScope({
  user,
  canRead,
  canManage,
  readableSystemIds,
}: {
  user: AuthUser | undefined;
  canRead: boolean;
  canManage: boolean;
  readableSystemIds: string[];
}): AssignmentRowScope {
  if (!user) return { kind: "forbidden" };
  if (user.type === "service") return { kind: "all" };
  if (canRead && hasGlobalConfigurationRead(user)) return { kind: "all" };
  if (canManage) return { kind: "all" };
  if (canRead) {
    return readableSystemIds.length === 0
      ? { kind: "all" }
      : { kind: "scoped", systemIds: readableSystemIds };
  }
  if (readableSystemIds.length === 0) return { kind: "forbidden" };
  return { kind: "scoped", systemIds: readableSystemIds };
}

/**
 * The platform verdict on `action` for the configuration, FAILS CLOSED: an S2S
 * error yields `false`, i.e. narrower access, never wider. The verdict is the
 * global rule (unless the configuration is private to teams the caller is not
 * on) OR a team role: direct on the configuration, or inherited from its
 * assigned systems (read: any; operate/manage: every one).
 */
async function checkConfigurationAction({
  auth,
  user,
  configurationId,
  action,
  hasGlobalAccess,
}: {
  auth: AuthService;
  user: AuthUser;
  configurationId: string;
  action: "read" | "manage";
  hasGlobalAccess: boolean;
}): Promise<boolean> {
  if (!isGrantHolder(user)) return false;
  try {
    const result = await auth.check({
      userId: user.id,
      userType: user.type,
      objectType: healthCheckResourceTypes.configuration,
      objectId: configurationId,
      action,
      hasGlobalAccess,
    });
    return result.hasAccess;
  } catch {
    // SECURITY: fail closed - an auth outage must not widen access.
    return false;
  }
}

/**
 * May the caller READ the configuration (platform verdict, see the module
 * doc)? Services are trusted.
 */
export async function canReadConfiguration({
  auth,
  user,
  configurationId,
}: {
  auth: AuthService;
  user: AuthUser;
  configurationId: string;
}): Promise<boolean> {
  if (user.type === "service") return true;
  return checkConfigurationAction({
    auth,
    user,
    configurationId,
    action: "read",
    hasGlobalAccess: hasGlobalConfigurationRead(user),
  });
}

/**
 * May the caller MANAGE the configuration through a TEAM role (direct, or the
 * Editor role on every assigned system)? Global manage is deliberately not
 * consulted: a global holder already sees every row (see
 * {@link resolveAssignmentRowScope}).
 */
export function canManageConfigurationByTeam({
  auth,
  user,
  configurationId,
}: {
  auth: AuthService;
  user: AuthUser;
  configurationId: string;
}): Promise<boolean> {
  return checkConfigurationAction({
    auth,
    user,
    configurationId,
    action: "manage",
    hasGlobalAccess: false,
  });
}

/**
 * Resolve which of `allSystemIds` the caller may READ - via a team role on the
 * system, or via the global `catalog.system.read`/`.manage` rule (the
 * parentScope convention). The global flag is passed to the platform decision
 * (never short-circuited here), so a team-private system stays hidden from a
 * global reader without a team role. FAILS CLOSED on S2S errors.
 */
export async function listReadableSystemIds({
  auth,
  user,
  allSystemIds,
}: {
  auth: AuthService;
  user: AuthUser;
  allSystemIds: string[];
}): Promise<string[]> {
  if (!isGrantHolder(user)) return [];
  if (allSystemIds.length === 0) return [];
  const rules = user.accessRules ?? [];
  try {
    return await auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType: catalogResourceTypes.system,
      objectIds: allSystemIds,
      action: "read",
      hasGlobalAccess: isRuleGranted({
        granted: rules,
        rule: QUALIFIED_SYSTEM_READ_RULE,
      }),
    });
  } catch {
    // SECURITY: fail closed - an auth outage must not widen access.
    return [];
  }
}

/**
 * Per-object check for the relaxed single-configuration read: the caller may
 * read the configuration iff the platform verdict allows it (global
 * configuration read on a non-private configuration, a team role on it, or a
 * role on an assigned system), or they have READ access to at least one system
 * the configuration is assigned to (a system's team may inspect the checks that
 * run on their system - the same exposure `getSystemConfigurations` already
 * allows). `getAssignedSystemIds` is lazy so the assignment lookup only runs
 * when the cheaper checks did not already decide. FAILS CLOSED on S2S errors.
 */
export async function canReadConfigurationScope({
  auth,
  user,
  configurationId,
  getAssignedSystemIds,
}: {
  auth: AuthService;
  user: AuthUser | undefined;
  configurationId: string;
  getAssignedSystemIds: () => Promise<string[]>;
}): Promise<boolean> {
  if (!user) return false;
  if (user.type === "service") return true;
  if (!isGrantHolder(user)) return false;

  if (await canReadConfiguration({ auth, user, configurationId })) {
    return true;
  }

  try {
    const assignedSystemIds = await getAssignedSystemIds();
    const readable = await listReadableSystemIds({
      auth,
      user,
      allSystemIds: assignedSystemIds,
    });
    return readable.length > 0;
  } catch {
    // SECURITY: fail closed - an auth outage must not widen access.
    return false;
  }
}

/**
 * PURE decision for `associateSystem`: may the caller ATTACH `configurationId`
 * to a system they manage (the system-manage half is the contract's
 * `parentScope`)? Without this, a system manager could attach ANY
 * configuration - including another team's private one carrying secrets - to
 * their own system and read its runs as that system's owning team.
 *
 * - Updating an EXISTING assignment (thresholds, enabled, envs) attaches
 *   nothing new, so it stays allowed (no behavior change for system teams that
 *   tune checks an administrator attached).
 * - Services (GitOps, automation) are trusted.
 * - Otherwise the caller must be able to READ the configuration by the
 *   platform verdict (`canReadConfiguration`): global read on a configuration
 *   that is not private to other teams, a team role on it, or a role on a
 *   system it is already assigned to.
 */
export function resolveAssociateConfigurationAccess({
  user,
  alreadyAssociated,
  canRead,
}: {
  user: AuthUser | undefined;
  alreadyAssociated: boolean;
  canRead: boolean;
}): boolean {
  if (!user) return false;
  if (alreadyAssociated) return true;
  if (user.type === "service") return true;
  return canRead;
}
