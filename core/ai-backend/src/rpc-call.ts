import type { RpcClient } from "@checkstack/backend-api";
import type { ClientDefinition } from "@checkstack/common";

type UntypedProcedure = (input: unknown) => Promise<unknown>;

/**
 * Invoke `<pluginId>.<procedureKey>` through a USER-SCOPED {@link RpcClient}.
 *
 * This is the single place ai-backend crosses the untyped transport boundary to
 * call a procedure it only knows by name (a contract-projected tool). The client
 * MUST be bound to the originating principal (see `tool-executor.ts`): the call
 * then re-enters the live router as that user, so handler-side authorization
 * (access rules and per-resource / team scoping) applies exactly as for a direct
 * UI call. It must never be the trusted service client.
 */
export async function callPluginProcedure({
  rpcClient,
  pluginId,
  procedureKey,
  input,
  apiVersion,
}: {
  rpcClient: RpcClient;
  pluginId: string;
  procedureKey: string;
  input: unknown;
  /** Contract version to call (the plugin's current version; default 1). */
  apiVersion?: number;
}): Promise<unknown> {
  // `forPlugin` only reads `.pluginId` and `.version`, so a bare definition is
  // enough.
  const pluginClient = rpcClient.forPlugin({
    pluginId,
    version: apiVersion,
  } as ClientDefinition) as Record<string, UntypedProcedure> | undefined;
  if (!pluginClient) {
    throw new Error(`No RPC client for plugin "${pluginId}".`);
  }
  const procedure = pluginClient[procedureKey];
  if (typeof procedure !== "function") {
    throw new TypeError(
      `Procedure "${pluginId}.${procedureKey}" is not callable.`,
    );
  }
  return procedure(input);
}
