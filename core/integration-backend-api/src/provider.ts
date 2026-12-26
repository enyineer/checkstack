import type {
  ConnectionTestOutcome,
  RegistryDefinition,
  Text,
  Logger,
} from "@checkstack/common";
import type { ProviderConnection } from "@checkstack/integration-common";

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
 * An external system Checkstack can connect to. Register one per system to
 * offer its connection form, a connection test and the dropdown options that
 * automation actions using the connection show.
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
   * What uses the connections of this provider, as a plural phrase that can
   * start a sentence: "On-call schedules". Shown where a connection is added or
   * changed ("On-call schedules can use it right away."). Default "Automations".
   */
  usedBy?: Text;

  /**
   * Optional: Test the connection configuration.
   * Called when admin clicks "Test Connection" in the connections UI.
   */
  testConnection?(params: {
    config: TConnection;
  }): Promise<ConnectionTestOutcome>;

  /**
   * Optional: Fetch dynamic options for cascading dropdowns inside
   * automation action config forms. Resolver names are declared via
   * `configString({ "x-options-resolver": "name" })` in action configs.
   */
  getConnectionOptions?(
    params: GetConnectionOptionsParams<TConnection>
  ): Promise<ConnectionOption[]>;
}
