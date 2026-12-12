import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { TargetReader } from "./outcome-types";

/**
 * Build the {@link TargetReader} for an RPC caller, so a target provider sees
 * exactly what the caller may see: a user re-enters the router as that user,
 * a service account as that application. A trusted backend service keeps the
 * trusted client (it is already allowed everything).
 */
export function createCallerTargetReader({
  rpcClient,
  rpcClientAs,
  rpcClientAsUser,
}: {
  rpcClient: RpcClient;
  rpcClientAs: (applicationId: string) => Promise<RpcClient>;
  rpcClientAsUser: (userId: string) => Promise<RpcClient>;
}): (user: AuthUser | undefined) => Promise<TargetReader | undefined> {
  return async (user) => {
    if (!user) return;
    switch (user.type) {
      case "user": {
        return { rpcClient: await rpcClientAsUser(user.id) };
      }
      case "application": {
        return { rpcClient: await rpcClientAs(user.id) };
      }
      case "service": {
        return { rpcClient };
      }
    }
  };
}
