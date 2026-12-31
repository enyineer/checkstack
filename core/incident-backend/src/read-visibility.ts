import { isRuleGranted } from "@checkstack/common";
import type { RpcContext, AuthService } from "@checkstack/backend-api";
import {
  incidentAccess,
  incidentResourceTypes,
  type IncidentVisibility } from "@checkstack/incident-common";

/**
 * Read-path audience level for the caller. Drives which incident updates/links
 * ship in a payload (Item 3/5): filtering is enforced SERVER-SIDE here, never
 * via CSS - a hidden item is never serialized.
 *
 * - `public`: anonymous callers and the public status-page projection.
 * - `authenticated`: a logged-in user who cannot manage this incident.
 * - `manager`: a caller who may see internal detail (holds View internal
 *   incident updates, or manages this incident globally / via a team grant), or
 *   a trusted service call.
 */
export type ReadAudience = "public" | "authenticated" | "manager";

/** Whether an item of the given visibility is exposed at the caller's audience. */
export function isVisibleAtAudience(
  visibility: IncidentVisibility,
  audience: ReadAudience,
): boolean {
  if (audience === "manager") return true;
  if (audience === "authenticated") return visibility !== "internal";
  return visibility === "public";
}

/** Filter a list of visibility-carrying items to what the audience may see. */
export function filterByAudience<T extends { visibility: IncidentVisibility }>(
  items: T[],
  audience: ReadAudience,
): T[] {
  return items.filter((item) => isVisibleAtAudience(item.visibility, audience));
}

/**
 * Strip the manager-only `editHistory` from updates for any non-manager
 * audience. An update's CURRENT visibility gates the whole row, but a PRIOR
 * version archived in `editHistory` could have been `internal` before being made
 * `public` - so exposing history to a public / logged-in reader would leak prior
 * internal content. The simplest safe rule (and the one applied here): edit
 * history is manager-only. Managers get the array untouched; everyone else gets
 * it removed from the payload.
 */
export function scopeEditHistory<T extends { editHistory?: unknown }>(
  updates: T[],
  audience: ReadAudience,
): T[] {
  if (audience === "manager") return updates;
  return updates.map((u) => ({ ...u, editHistory: undefined }));
}

/**
 * Strip who wrote an update for any non-manager audience: the account ids and
 * names of the staff are not part of what a reader is told. The caller's own
 * updates keep their author, because a responder may edit those.
 */
export function scopeAuthors<T extends { createdBy?: string }>({
  updates,
  audience,
  userId,
}: {
  updates: T[];
  audience: ReadAudience;
  /** The caller: a signed-in user or an application. */
  userId: string | undefined;
}): T[] {
  if (audience === "manager") return updates;
  return updates.map((u) =>
    userId !== undefined && u.createdBy === userId
      ? u
      : { ...u, createdBy: undefined, createdByName: undefined },
  );
}

/**
 * Whether the caller may MANAGE this incident: the global manage rule OR a team
 * grant to manage THIS incident. A trusted service call counts as a manager.
 * Used for "edit any update" and as one of the two ways to see internal detail.
 */
export async function resolveIncidentManage({
  context,
  incidentId,
}: {
  context: { user: RpcContext["user"]; auth: Pick<AuthService, "check"> };
  incidentId: string;
}): Promise<boolean> {
  const user = context.user;
  if (!user) return false;
  if (user.type === "service") return true;

  const manageRuleId = incidentAccess.incident.manage.qualifiedId;
  const rules = user.accessRules ?? [];
  if (isRuleGranted({ granted: rules, rule: manageRuleId })) return true;

  if (user.type === "user" || user.type === "application") {
    const { hasAccess } = await context.auth.check({
      userId: user.id,
      userType: user.type,
      objectType: incidentResourceTypes.incident,
      objectId: incidentId,
      action: "manage",
      hasGlobalAccess: false,
    });
    if (hasAccess) return true;
  }
  return false;
}

/**
 * Resolve the caller's audience for a specific incident. A trusted service call
 * is treated as `manager` (server-to-server reads are not the public surface -
 * the public status page filters to `public` separately in its widget). An
 * anonymous caller (no user) is `public`. Otherwise the caller sees the internal
 * half (`manager` audience) when they hold the explicit "View internal incident
 * updates" rule globally, OR can manage THIS incident (global manage or a team
 * grant). Everyone else is `authenticated`.
 */
export async function resolveIncidentAudience({
  context,
  incidentId,
}: {
  // Only the caller + the auth `check` are needed; a narrow shape keeps this
  // unit testable without constructing a full RpcContext / AuthService.
  context: { user: RpcContext["user"]; auth: Pick<AuthService, "check"> };
  incidentId: string;
}): Promise<ReadAudience> {
  const user = context.user;
  if (!user) return "public";
  if (user.type === "service") return "manager";

  const internalRuleId = incidentAccess.internal.qualifiedId;
  if (
    isRuleGranted({ granted: user.accessRules ?? [], rule: internalRuleId })
  ) {
    return "manager";
  }
  return (await resolveIncidentManage({ context, incidentId }))
    ? "manager"
    : "authenticated";
}

/**
 * May the caller edit this incident update? A caller who can manage the incident
 * edits any update; a caller who can only respond (operate) edits just the
 * updates they posted themselves. Pure so the decision is unit tested.
 */
export function canEditIncidentUpdate({
  isManager,
  updateCreatedBy,
  userId,
}: {
  isManager: boolean;
  updateCreatedBy: string | null | undefined;
  userId: string | undefined;
}): boolean {
  if (isManager) return true;
  return !!userId && !!updateCreatedBy && updateCreatedBy === userId;
}
