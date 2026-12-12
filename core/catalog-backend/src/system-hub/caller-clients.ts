import {
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
  type RpcClient,
  type RpcContext,
} from "@checkstack/backend-api";
import { AutomationApi } from "@checkstack/automation-common";
import { GitOpsApi } from "@checkstack/gitops-common";
import { StatusPageApi } from "@checkstack/status-page-common";
import { TriageApi } from "@checkstack/triage-common";
import type { CatalogAccessCaller } from "@checkstack/catalog-common";
import type { SystemHubPlatformClients } from "./hub-service";

/**
 * Which RPC client reads the platform sources for a caller (pinned by
 * `caller-clients.test.ts`):
 * - a trusted SERVICE caller keeps the trusted service client;
 * - everyone else (user, application, anonymous) gets a client that re-enters
 *   `/api` AS THE CALLER (only their cookie / bearer is forwarded), so the
 *   platform procedure applies the caller's own access rules and team grants.
 *   An anonymous caller has no forwardable credentials, so authenticated
 *   platform procedures reject and the source reads as inaccessible.
 *
 * Never hand the trusted client to a non-service caller: it would widen the
 * caller to everything the platform holds.
 */
export function pickPlatformRpcClient({
  user,
  trusted,
  callerScoped,
}: {
  user: CatalogAccessCaller;
  trusted: RpcClient;
  callerScoped: () => RpcClient;
}): RpcClient {
  return user?.type === "service" ? trusted : callerScoped();
}

/** Build the per-request platform clients factory used by the router. */
export function createCallerPlatformClients({
  rpcClient,
  internalUrl,
}: {
  rpcClient: RpcClient;
  internalUrl: string;
}): (context: Pick<RpcContext, "user" | "requestHeaders">) => SystemHubPlatformClients {
  return (context) => {
    const client = pickPlatformRpcClient({
      user: context.user,
      trusted: rpcClient,
      callerScoped: () =>
        createUserScopedRpcClient({
          internalUrl,
          forwardHeaders: forwardableAuthHeadersFrom(context.requestHeaders),
        }),
    });
    return {
      statusPages: client.forPlugin(StatusPageApi),
      automations: client.forPlugin(AutomationApi),
      gitops: client.forPlugin(GitOpsApi),
      triage: client.forPlugin(TriageApi),
    };
  };
}
