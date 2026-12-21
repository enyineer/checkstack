import { APPLICATIONS_ROLE_ID, type RoleDto } from "@checkstack/auth-common";

const PRESET_ORDER = ["viewer", "responder", "editor", "admin"];

/**
 * The order roles are offered for assignment: the built-in presets from least
 * to most access (Viewer, Responder, Editor, Admin), then custom roles by name.
 */
export function sortRolesForAssignment<T extends Pick<RoleDto, "id" | "name"> & { kind?: RoleDto["kind"] }>({
  roles,
}: {
  roles: readonly T[];
}): T[] {
  const rank = (role: T): number => {
    const index = PRESET_ORDER.indexOf(role.id);
    return role.kind === "preset" && index !== -1 ? index : PRESET_ORDER.length;
  };
  return [...roles].toSorted(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
}

/**
 * The roles a PERSON can be given: not the anonymous role, and not the
 * application-only role, which exists for external API applications.
 */
export function rolesForPeople<T extends Pick<RoleDto, "id" | "isAssignable">>({
  roles,
}: {
  roles: readonly T[];
}): T[] {
  return roles.filter(
    (role) => role.isAssignable !== false && role.id !== APPLICATIONS_ROLE_ID,
  );
}
