import { ADMIN_ROLE_ID } from "@checkstack/auth-common";

/**
 * The complete list "Save changes" sends: what is ticked, plus the roles the
 * account has that the dialog does not offer, so saving never drops one unseen.
 */
export function nextRoleIds({
  current,
  offered,
  ticked,
}: {
  current: readonly string[];
  offered: readonly string[];
  ticked: ReadonlySet<string>;
}): string[] {
  return [
    ...current.filter((id) => !offered.includes(id)),
    ...offered.filter((id) => ticked.has(id)),
  ];
}

/** Whether saving turns somebody into an administrator who is not one yet. */
export function addsAdministrator({
  current,
  next,
}: {
  current: readonly string[];
  next: readonly string[];
}): boolean {
  return next.includes(ADMIN_ROLE_ID) && !current.includes(ADMIN_ROLE_ID);
}
