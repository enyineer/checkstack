import {
  listAccessibleInBatches,
  type RpcClient,
} from "@checkstack/backend-api";
import type { AccessRule } from "@checkstack/common";
import { SYSTEM_SCOPE_KIND, type AiSystemScopeRegistry } from "./system-scope";
import { AuthApi } from "@checkstack/auth-common";

/**
 * Resolves the subset of `systemIds` a non-global principal may see for a
 * resource type, applying the SAME team/instance grants the RPC middleware
 * enforces for list/record endpoints (via auth's `listAccessibleObjectIds`).
 */
export interface SystemAccessResolver {
  accessibleSystemIds(args: {
    userId: string;
    userType: "user" | "application";
    resourceType: string;
    systemIds: string[];
    action: "read" | "operate" | "manage";
    hasGlobalAccess: boolean;
  }): Promise<string[]>;
}

/**
 * Build a {@link SystemAccessResolver} backed by the auth plugin's
 * `listAccessibleObjectIds` S2S query - the exact primitive the RPC middleware
 * uses to filter list/record endpoints by team grants. A plugin gets its
 * `rpcClient` from `coreServices.rpcClient` in `init`.
 */
export function createSystemAccessResolver(
  rpcClient: RpcClient,
): SystemAccessResolver {
  const authClient = rpcClient.forPlugin(AuthApi);
  return {
    accessibleSystemIds: ({
      userId,
      userType,
      resourceType,
      systemIds,
      action,
      hasGlobalAccess,
    }) =>
      listAccessibleInBatches({
        objectIds: systemIds,
        list: (objectIds) =>
          authClient.listAccessibleObjectIds({
            userId,
            userType,
            objectType: resourceType,
            objectIds,
            action,
            hasGlobalAccess,
          }),
      }),
  };
}

/**
 * A {@link SystemAccessResolver} that also knows which access rules gate a
 * system, as contributed by the plugin that owns systems (see
 * `aiSystemScopeExtensionPoint`). Used by the memory feature.
 */
export interface ScopedSystemAccessResolver extends SystemAccessResolver {
  /** The access rule that gates `action` on a system. */
  systemAccessRule(args: { action: "read" | "operate" | "manage" }): AccessRule;
}

/**
 * Build a {@link ScopedSystemAccessResolver}: the auth-backed resolver plus the
 * system access rules from the contributed {@link AiSystemScopeRegistry}.
 */
export function createScopedSystemAccessResolver({
  rpcClient,
  systemScope,
}: {
  rpcClient: RpcClient;
  systemScope: AiSystemScopeRegistry;
}): ScopedSystemAccessResolver {
  return {
    ...createSystemAccessResolver(rpcClient),
    systemAccessRule: ({ action }) =>
      systemScope.ruleFor({ kind: SYSTEM_SCOPE_KIND, action }),
  };
}
