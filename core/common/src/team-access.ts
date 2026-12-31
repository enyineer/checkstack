/**
 * The pure team-access engine: team roles on an object, the actions they
 * satisfy, inheritance through a parent (system) and the single decision
 * function every layer shares (the auth store, the middleware tests, the access
 * explainer, the frontend).
 *
 * No I/O lives here. The auth store fetches tuples; this module decides.
 */

import type { TeamAccessAction } from "./access-utils";

/**
 * The four team roles on a resource, lowest to highest.
 *
 * - `viewer`: READ.
 * - `responder`: READ + OPERATE (acknowledge, post an update, resolve, run now).
 * - `editor`: READ + OPERATE + MANAGE (change configuration, delete).
 * - `owner`: editor + may SHARE the resource with other teams. One owning team
 *   per object.
 */
export const TEAM_ROLES = ["viewer", "responder", "editor", "owner"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

/**
 * What a team role is checked against. `share` is the owner-only act of
 * granting other teams access to the object; it is never a rule level.
 */
export type ObjectAccessAction = TeamAccessAction | "share";

const READ_ROLES: readonly TeamRole[] = [
  "viewer",
  "responder",
  "editor",
  "owner",
];
const OPERATE_ROLES: readonly TeamRole[] = ["responder", "editor", "owner"];
const MANAGE_ROLES: readonly TeamRole[] = ["editor", "owner"];
const SHARE_ROLES: readonly TeamRole[] = ["owner"];

/** The team roles that satisfy `action`. */
export function teamRolesSatisfying({
  action,
}: {
  action: ObjectAccessAction;
}): readonly TeamRole[] {
  switch (action) {
    case "read": {
      return READ_ROLES;
    }
    case "operate": {
      return OPERATE_ROLES;
    }
    case "manage": {
      return MANAGE_ROLES;
    }
    case "share": {
      return SHARE_ROLES;
    }
  }
}

/** Whether a stored relation string is a team role (not `creator`/`private`). */
export function isTeamRole(relation: string): relation is TeamRole {
  return (TEAM_ROLES as readonly string[]).includes(relation);
}

/** Whether the team role `role` satisfies `action`. */
export function teamRoleSatisfies({
  role,
  action,
}: {
  role: string;
  action: ObjectAccessAction;
}): boolean {
  return (
    isTeamRole(role) && teamRolesSatisfying({ action }).includes(role)
  );
}

/** Relation name of the privacy marker tuple `(object, "private", public:*)`. */
export const PRIVATE_RELATION = "private";
export const PUBLIC_SUBJECT_TYPE = "public";
export const PUBLIC_SUBJECT_ID = "*";

/** One stored tuple of an object: `<subject> has <relation> on the object`. */
export interface ObjectTuple {
  relation: string;
  subjectType: string;
  subjectId: string;
}

/**
 * How a child resource type relates to its parent system.
 *
 * - `operational`: records people act on during operations (incidents,
 *   maintenances, acknowledgements). A role satisfying the action on ANY linked
 *   system satisfies it on the child.
 * - `configuration`: things that define how monitoring works (health checks,
 *   SLOs, streams, automations, dashboards). Reading needs ANY linked system;
 *   operating and managing need EVERY linked system.
 */
export type InheritanceKind = "operational" | "configuration";

/** One linked parent system with the tuples relevant to the caller. */
export interface InheritedParent {
  /** Parent object id (for explanations). */
  id?: string;
  /** The parent's tuples (at least its privacy marker and the caller's teams). */
  tuples: ObjectTuple[];
}

/** The parent systems a child inherits through. Omit (or empty) for none. */
export interface InheritedAccess {
  kind: InheritanceKind;
  parents: InheritedParent[];
}

/** Whether `tuples` carry the privacy marker (the global path is closed). */
export function hasPrivateMarker({ tuples }: { tuples: ObjectTuple[] }): boolean {
  return tuples.some(
    (t) =>
      t.subjectType === PUBLIC_SUBJECT_TYPE && t.relation === PRIVATE_RELATION,
  );
}

/** Whether one of the caller's teams holds a role satisfying `action` in `tuples`. */
export function hasTeamRole({
  tuples,
  teamIds,
  action,
}: {
  tuples: ObjectTuple[];
  teamIds: ReadonlySet<string>;
  action: ObjectAccessAction;
}): boolean {
  return tuples.some(
    (t) =>
      t.subjectType === "team" &&
      teamIds.has(t.subjectId) &&
      teamRoleSatisfies({ role: t.relation, action }),
  );
}

/**
 * The child's own privacy: its own marker, or every linked system is private
 * (an object touching at least one public system stays reachable through it,
 * matching the "read = any linked system" rule).
 */
export function isPrivateObject({
  tuples,
  inherited,
}: {
  tuples: ObjectTuple[];
  inherited?: InheritedAccess;
}): boolean {
  if (hasPrivateMarker({ tuples })) return true;
  const parents = inherited?.parents ?? [];
  return (
    parents.length > 0 &&
    parents.every((p) => hasPrivateMarker({ tuples: p.tuples }))
  );
}

/**
 * Whether a team role on the linked parents satisfies `action` on the child:
 * read always needs ANY parent; operate/manage/share need ANY parent for an
 * `operational` child and EVERY parent for a `configuration` child. A child
 * with no linked parent inherits nothing.
 */
export function inheritedRoleSatisfies({
  inherited,
  teamIds,
  action,
}: {
  inherited?: InheritedAccess;
  teamIds: ReadonlySet<string>;
  action: ObjectAccessAction;
}): boolean {
  const parents = inherited?.parents ?? [];
  if (!inherited || parents.length === 0) return false;
  const satisfied = parents.map((p) =>
    hasTeamRole({ tuples: p.tuples, teamIds, action }),
  );
  if (action === "read" || inherited.kind === "operational") {
    return satisfied.some(Boolean);
  }
  return satisfied.every(Boolean);
}

/**
 * THE access decision for ONE object, given its tuples (and, for a child type,
 * the tuples of its linked parent systems).
 *
 * - PRIVATE (own marker, or every linked system private): the global path is
 *   closed - team roles only (direct or inherited). Nobody with no role is let
 *   in, however many global rules they hold.
 * - Otherwise the caller's global verdict OR a team role (direct or inherited)
 *   satisfying the action. A team grant never restricts: it is purely additive
 *   for someone who lacks the global rule.
 */
export function evaluateAccess({
  tuples,
  userTeamIds,
  action,
  hasGlobalAccess,
  inherited,
}: {
  tuples: ObjectTuple[];
  userTeamIds: readonly string[];
  action: ObjectAccessAction;
  hasGlobalAccess: boolean;
  inherited?: InheritedAccess;
}): boolean {
  const teamIds = new Set(userTeamIds);
  const viaTeam =
    hasTeamRole({ tuples, teamIds, action }) ||
    inheritedRoleSatisfies({ inherited, teamIds, action });
  if (isPrivateObject({ tuples, inherited })) return viaTeam;
  return hasGlobalAccess || viaTeam;
}
