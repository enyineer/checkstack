import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { TargetReader } from "@checkstack/automation-backend-api";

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
  rpcClientAs: (args: { applicationId: string }) => Promise<RpcClient>;
  rpcClientAsUser: (args: { userId: string }) => Promise<RpcClient>;
}): (user: AuthUser | undefined) => Promise<TargetReader | undefined> {
  return async (user) => {
    if (!user) return;
    switch (user.type) {
      case "user": {
        return { rpcClient: await rpcClientAsUser({ userId: user.id }) };
      }
      case "application": {
        return { rpcClient: await rpcClientAs({ applicationId: user.id }) };
      }
      case "service": {
        return { rpcClient };
      }
    }
  };
}
