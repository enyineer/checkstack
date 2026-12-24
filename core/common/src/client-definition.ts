import { declaringPluginId } from "./plugin-arguments";
import type { ContractRouterClient, AnyContractRouter } from "@orpc/contract";
import type { PluginMetadata } from "./plugin-metadata";
import { declareClientApiVersion, resolveApiVersion } from "./api-version";

/**
 * A client definition that bundles an RPC contract with its plugin metadata.
 * Used for type-safe plugin RPC consumption and TanStack Query integration.
 *
 * @example
 * ```typescript
 * // Define in the plugin's *-common package
 * export const StationApi = createClientDefinition({ plugin: pluginMetadata, contract: stationContract });
 *
 * // Use in frontend with TanStack Query hooks
 * const stationClient = usePluginClient(StationApi);
 * const station = stationClient.getStation.useGatedQuery({ id });
 * ```
 */
export interface ClientDefinition<
  TContract extends AnyContractRouter = AnyContractRouter
> {
  readonly pluginId: string;
  readonly contract: TContract;
  /**
   * Contract version this definition was built against (default 1). Clients
   * address `/api/<pluginId>/v<version>/...`.
   */
  readonly version?: number;
  /**
   * Phantom type for contract type inference.
   * This property doesn't exist at runtime - it's only used by TypeScript
   * to carry the contract type information for type inference.
   */
  readonly __contractType?: TContract;
}

/**
 * Type helper to extract the client type from a ClientDefinition.
 *
 * @example
 * ```typescript
 * type AuthClient = InferClient<typeof AuthApi>;
 * // Equivalent to: ContractRouterClient<typeof authContract>
 * ```
 */
export type InferClient<T extends ClientDefinition> =
  T extends ClientDefinition<infer C> ? ContractRouterClient<C> : never;

/**
 * Create a typed client definition for a plugin's RPC contract.
 *
 * This bundles the contract with the plugin metadata, enabling type-safe
 * TanStack Query hooks that expose only .useQuery() or .useMutation() based
 * on the procedure's operationType.
 *
 * @returns A ClientDefinition object that can be passed to usePluginClient()
 *
 * @example
 * ```typescript
 * // In @checkstack/auth-common
 * import { authContract } from "./rpc-contract";
 * import { pluginMetadata } from "./plugin-metadata";
 *
 * export const AuthApi = createClientDefinition({ plugin: pluginMetadata, contract: authContract });
 *
 * // In consumer (frontend)
 * const authClient = usePluginClient(AuthApi);
 * const users = authClient.getUsers.useGatedQuery({}); // Type-safe!
 * const deleteUser = authClient.deleteUser.useMutation(); // Type-safe!
 * ```
 */
export function createClientDefinition<TContract extends AnyContractRouter>({
  plugin,
  contract,
  version,
}: {
  /** The plugin that serves the contract (its `pluginMetadata`). */
  plugin: PluginMetadata;
  contract: TContract;
  /** The contract version to call; defaults to the plugin's `apiVersion`. */
  version?: number;
}): ClientDefinition<TContract> {
  const pluginId = declaringPluginId({
    plugin,
    what: "createClientDefinition",
    args: { contract },
  });
  const called = version ?? resolveApiVersion({ metadata: plugin });
  declareClientApiVersion({ pluginId, version: called });
  return {
    pluginId,
    contract,
    version: called,
  } as ClientDefinition<TContract>;
}
