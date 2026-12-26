import { isRuleGranted } from "@checkstack/common";
import type {
  AuthService,
  AuthUser,
  ResourceResolver,
} from "@checkstack/backend-api";
import type { ReadableIdsFn } from "./items";

/**
 * Whether the caller holds the resolver's global READ rule. `undefined` when
 * the resolver does not say which rule that is (the type cannot be checked).
 * Pure.
 */
export function decideGlobalRead({
  accessRules,
  readAccessRuleId,
}: {
  accessRules: readonly string[];
  readAccessRuleId: string | undefined;
}): boolean | undefined {
  if (readAccessRuleId === undefined) return undefined;
  return isRuleGranted({ granted: accessRules, rule: readAccessRuleId });
}

/**
 * The readable-id check behind Starred / Recent label refresh: the same
 * verdict `listFilter` post-filters give (global read rule, else a team grant on
 * the instance), asked of the auth service in ONE batch per resource type.
 * Fails CLOSED: a type whose resolver names no read rule, a caller that is not
 * a user or application, or an auth-service error all yield nothing readable.
 */
export function createReadableIds({
  auth,
  user,
}: {
  auth: Pick<AuthService, "listAccessibleObjectIds">;
  user: AuthUser | undefined;
}): ReadableIdsFn {
  return async ({
    resourceType,
    resolver,
    ids,
  }: {
    resourceType: string;
    resolver: ResourceResolver;
    ids: string[];
  }) => {
    if (!user || (user.type !== "user" && user.type !== "application")) {
      return [];
    }
    const hasGlobalAccess = decideGlobalRead({
      accessRules: user.accessRules ?? [],
      readAccessRuleId: resolver.readAccess?.qualifiedId,
    });
    if (hasGlobalAccess === undefined) return [];
    try {
      return await auth.listAccessibleObjectIds({
        userId: user.id,
        userType: user.type,
        objectType: resourceType,
        objectIds: ids,
        action: "read",
        hasGlobalAccess,
      });
    } catch {
      return [];
    }
  };
}
