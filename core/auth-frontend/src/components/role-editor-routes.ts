import { resolveRoute } from "@checkstack/common";
import { authRoutes } from "@checkstack/auth-common";

/** Query parameter of the role create route naming the role to duplicate. */
export const DUPLICATE_ROLE_PARAM = "from";

/** The role editor opened on a copy of `roleId` (`/settings/access/role/new?from=`). */
export function duplicateRolePath({ roleId }: { roleId: string }): string {
  return `${resolveRoute(authRoutes.routes.roleCreate)}?${new URLSearchParams({
    [DUPLICATE_ROLE_PARAM]: roleId,
  })}`;
}

/** Settings > Teams and access > Roles, where the editor returns to. */
export function rolesListPath(): string {
  return resolveRoute(authRoutes.routes.accessSection, { section: "roles" });
}
