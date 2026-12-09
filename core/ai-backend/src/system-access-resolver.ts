import type { RpcClient } from "@checkstack/backend-api";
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
    action: "read" | "manage";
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
      authClient.listAccessibleObjectIds({
        userId,
        userType,
        objectType: resourceType,
        objectIds: systemIds,
        action,
        hasGlobalAccess,
      }),
  };
}
