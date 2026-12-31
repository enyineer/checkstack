import { DEFAULT_ROLE_ID } from "@checkstack/auth-common";

/** The roles a new user is created with unless the admin changes them. */
export const NEW_USER_DEFAULT_ROLE_IDS: readonly string[] = [DEFAULT_ROLE_ID];

/**
 * Whether the role selection of a new user needs a follow-up
 * `updateUserRoles` call. The platform already gives every new user the
 * default (Viewer) role, so exactly that selection needs no call; any other
 * selection (more roles, other roles, or none at all) replaces the set.
 */
export function newUserNeedsRoleUpdate({
  selectedRoleIds,
}: {
  selectedRoleIds: readonly string[];
}): boolean {
  return !(
    selectedRoleIds.length === NEW_USER_DEFAULT_ROLE_IDS.length &&
    selectedRoleIds.every((id) => NEW_USER_DEFAULT_ROLE_IDS.includes(id))
  );
}

/**
 * The pre-selected roles for the create-user dialog: the default role, when it
 * is assignable on this instance (it always is unless it was deleted from a
 * very old database).
 */
export function initialNewUserRoleIds({
  assignableRoleIds,
}: {
  assignableRoleIds: readonly string[];
}): string[] {
  return NEW_USER_DEFAULT_ROLE_IDS.filter((id) => assignableRoleIds.includes(id));
}
