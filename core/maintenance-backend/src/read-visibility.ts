import { isRuleGranted } from "@checkstack/common";
import type { RpcContext, AuthService } from "@checkstack/backend-api";
import {
  maintenanceAccess,
  maintenanceResourceTypes,
  type MaintenanceVisibility } from "@checkstack/maintenance-common";

/**
 * Read-path audience level for the caller. Drives which maintenance
 * updates/links ship in a payload (Item 3/5): filtering is enforced
 * SERVER-SIDE here, never via CSS - a hidden item is never serialized.
 *
 * - `public`: anonymous callers and the public status-page projection.
 * - `authenticated`: a logged-in user who cannot manage this maintenance.
 * - `manager`: a caller who may see internal detail (holds View internal
 *   maintenance updates, or manages this maintenance globally / via a team
 *   grant), or a trusted service call.
 */
export type ReadAudience = "public" | "authenticated" | "manager";

/** Whether an item of the given visibility is exposed at the caller's audience. */
export function isVisibleAtAudience(
  visibility: MaintenanceVisibility,
  audience: ReadAudience,
): boolean {
  if (audience === "manager") return true;
  if (audience === "authenticated") return visibility !== "internal";
  return visibility === "public";
}

/** Filter a list of visibility-carrying items to what the audience may see. */
export function filterByAudience<
  T extends { visibility: MaintenanceVisibility },
>(items: T[], audience: ReadAudience): T[] {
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
 * Whether the caller may MANAGE this maintenance: the global manage rule OR a
 * team grant to manage THIS maintenance. A trusted service call counts as a
 * manager. Used for "edit any update" and as one of the two ways to see
 * internal detail.
 */
export async function resolveMaintenanceManage({
  context,
  maintenanceId,
}: {
  context: { user: RpcContext["user"]; auth: Pick<AuthService, "check"> };
  maintenanceId: string;
}): Promise<boolean> {
  const user = context.user;
  if (!user) return false;
  if (user.type === "service") return true;

  const manageRuleId = maintenanceAccess.maintenance.manage.qualifiedId;
  const rules = user.accessRules ?? [];
  if (isRuleGranted({ granted: rules, rule: manageRuleId })) return true;

  if (user.type === "user" || user.type === "application") {
    const { hasAccess } = await context.auth.check({
      userId: user.id,
      userType: user.type,
      objectType: maintenanceResourceTypes.maintenance,
      objectId: maintenanceId,
      action: "manage",
      hasGlobalAccess: false,
    });
    if (hasAccess) return true;
  }
  return false;
}

/**
 * Resolve the caller's audience for a specific maintenance. A trusted service
 * call is treated as `manager` (the public status page filters to `public`
 * separately in its widget). An anonymous caller (no user) is `public`.
 * Otherwise the caller sees the internal half (`manager` audience) when they
 * hold the explicit "View internal maintenance updates" rule globally, OR can
 * manage THIS maintenance (global manage or a team grant).
 */
export async function resolveMaintenanceAudience({
  context,
  maintenanceId,
}: {
  // Only the caller + the auth `check` are needed; a narrow shape keeps this
  // unit testable without constructing a full RpcContext / AuthService.
  context: { user: RpcContext["user"]; auth: Pick<AuthService, "check"> };
  maintenanceId: string;
}): Promise<ReadAudience> {
  const user = context.user;
  if (!user) return "public";
  if (user.type === "service") return "manager";

  const internalRuleId = maintenanceAccess.internal.qualifiedId;
  if (
    isRuleGranted({ granted: user.accessRules ?? [], rule: internalRuleId })
  ) {
    return "manager";
  }
  return (await resolveMaintenanceManage({ context, maintenanceId }))
    ? "manager"
    : "authenticated";
}

/**
 * May the caller edit this maintenance update? A caller who can manage the
 * maintenance edits any update; a caller who can only respond (operate) edits
 * just the updates they posted themselves. Pure so it is unit tested.
 */
export function canEditMaintenanceUpdate({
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
