import type { ConnectionTestOutcome, RegistryDefinition, Text } from "@checkstack/common";
import type { ProviderConnection } from "@checkstack/integration-common";
import type {
  ConnectionOption,
  GetConnectionOptionsParams,
  ProviderDocumentation,
} from "@checkstack/integration-backend-api";

/**
 * Parameters of an erased provider's `getConnectionOptions`: the connection
 * getter returns the RAW stored connection (any provider), and `providerId`
 * names the provider the caller resolved, so the erased wrapper can reject a
 * connection of another provider before parsing it.
 */
export interface ErasedGetConnectionOptionsParams
  extends Omit<GetConnectionOptionsParams, "getConnectionWithCredentials"> {
  /** Qualified id of the provider the options are resolved for. */
  providerId: string;
  getConnectionWithCredentials: (
    connectionId: string
  ) => Promise<ProviderConnection | undefined>;
}

/**
 * The erased form of a provider that the registry stores (built by
 * `eraseIntegrationProvider`). Every function takes raw config and parses it
 * through the provider's own connection schema before calling the typed
 * definition, so the registry never casts a definition to an erased generic.
 */
export interface ErasedIntegrationProvider
  extends RegistryDefinition<unknown> {
  documentation?: ProviderDocumentation;
  /** What uses its connections: "On-call schedules". */
  usedBy?: Text;
  /** The typed definition this was erased from (identity lookups). */
  definition: object;
  testConnection?(params: { config: unknown }): Promise<ConnectionTestOutcome>;
  getConnectionOptions?(
    params: ErasedGetConnectionOptionsParams
  ): Promise<ConnectionOption[]>;
}

/**
 * Registered provider with full namespace information.
 */
export interface RegisteredIntegrationProvider extends ErasedIntegrationProvider {
  /** Fully qualified ID: {pluginId}.{id} */
  qualifiedId: string;

  /** Plugin that registered this provider */
  ownerPluginId: string;
}

