/**
 * Integration Provider Types — connection-only after the Automation
 * Platform migration. Per-event delivery context types are gone; the
 * Automation engine's `ActionExecutionContext` replaces them.
 */
import type { Logger } from "@checkstack/backend-api";
import type {
  ConnectionTestOutcome,
  RegistryDefinition,
  Text,
} from "@checkstack/common";
import type { ProviderConnection } from "@checkstack/integration-common";

/**
 * Result of testing a provider connection: the platform-wide
 * {@link ConnectionTestOutcome} (`ok`, `message`, optional `details` and
 * `durationMs`). The router measures the duration when the provider does not.
 */
export type TestConnectionResult = ConnectionTestOutcome;

/**
 * Documentation that helps users implement their endpoint for this provider.
 */
export interface ProviderDocumentation {
  /** Brief setup instructions (rendered as markdown) */
  setupGuide?: Text;
  /** Example request body (JSON string for syntax highlighting) */
  examplePayload?: string;
  /** HTTP headers that will be sent with each request */
  headers?: Array<{ name: string; description: string }>;
  /** Link to external documentation */
  externalDocsUrl?: string;
}

/**
 * Option returned by getConnectionOptions for dynamic dropdowns.
 */
export interface ConnectionOption {
  value: string;
  label: string;
  description?: string;
}

/**
 * Parameters for getConnectionOptions method.
 *
 * @template TConnection - The provider's connection config type, inferred from
 *   its `config` schema. Defaults to `unknown` so an un-parameterized
 *   annotation cannot read config fields without the compiler noticing.
 */
export interface GetConnectionOptionsParams<TConnection = unknown> {
  /** The connection ID to use for fetching options */
  connectionId: string;
  /** Name of the resolver (matches x-options-resolver in schema) */
  resolverName: string;
  /** Current form values for dependent fields */
  context: Record<string, unknown>;
  /** Logger for logging */
  logger: Logger;
  /**
   * Get a connection of THIS provider with full credentials, its config parsed
   * through the provider's own connection schema. `undefined` when the id does
   * not resolve to a connection of this provider.
   */
  getConnectionWithCredentials: (
    connectionId: string
  ) => Promise<{ config: TConnection } | undefined>;
}

/**
 * A connection whose config was parsed through its provider's schema (see
 * `ConnectionStore.getConnectionForProvider`).
 */
export type TypedProviderConnection<TConnection> = Omit<
  ProviderConnection,
  "config"
> & { config: TConnection };

/**
 * Integration provider definition.
 * Connection-provider definition. Plugins register one per external
 * system to expose a connection schema, test endpoint, and dynamic
 * dropdown resolvers used by the Automation editor's config forms.
 *
 * The legacy `config` (per-subscription) + `deliver` fields are gone:
 * those responsibilities moved to the Automation platform's
 * `ActionDefinition` (see `@checkstack/automation-backend`). Existing
 * subscriptions are migrated to automations on boot — see
 * `core/automation-backend/src/migration/`.
 *
 * `config` (inherited, required) is the site-wide connection config (schema,
 * version, migrations). The platform stores connections centrally via
 * ConfigService, shows a "Connections" management UI for it and makes the
 * connections selectable in automation action config forms.
 *
 * @template TConnection - Site-wide connection configuration type
 */
export interface IntegrationProvider<TConnection = unknown>
  extends RegistryDefinition<TConnection> {
  /**
   * Optional documentation to help users configure connections.
   * Displayed on the connections page.
   */
  documentation?: ProviderDocumentation;

  /**
   * Optional: Test the connection configuration.
   * Called when admin clicks "Test Connection" in the connections UI.
   */
  testConnection?(params: {
    config: TConnection;
  }): Promise<TestConnectionResult>;

  /**
   * Optional: Fetch dynamic options for cascading dropdowns inside
   * automation action config forms. Resolver names are declared via
   * `configString({ "x-options-resolver": "name" })` in action configs.
   */
  getConnectionOptions?(
    params: GetConnectionOptionsParams<TConnection>
  ): Promise<ConnectionOption[]>;
}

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
 * `defineIntegrationProvider`). Every function takes raw config and parses it
 * through the provider's own connection schema before calling the typed
 * definition, so the registry never casts a definition to an erased generic.
 */
export interface ErasedIntegrationProvider
  extends RegistryDefinition<unknown> {
  documentation?: ProviderDocumentation;
  /** The typed definition this was erased from (identity lookups). */
  definition: object;
  testConnection?(params: { config: unknown }): Promise<TestConnectionResult>;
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

