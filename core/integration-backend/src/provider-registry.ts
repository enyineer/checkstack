import type { PluginMetadata } from "@checkstack/common";
import {
  enforceConfigBounds,
  toJsonSchema,
  validateSecretIds,
} from "@checkstack/backend-api";
import type {
  ErasedIntegrationProvider,
  RegisteredIntegrationProvider,
} from "./provider-types";

/**
 * Registry for integration providers — now scoped to connection
 * management only. Per-subscription `config` + `deliver` moved to the
 * Automation platform's `ActionDefinition` (see
 * `@checkstack/automation-backend`); the legacy subscription system is
 * gone.
 */
export interface IntegrationProviderRegistry {
  /**
   * Register an integration provider, erased by `defineIntegrationProvider`.
   * Called via the extension point during plugin registration.
   */
  register(
    provider: ErasedIntegrationProvider,
    pluginMetadata: PluginMetadata
  ): void;

  /** Get all registered providers */
  getProviders(): RegisteredIntegrationProvider[];

  /** Get a specific provider by its fully qualified ID */
  getProvider(qualifiedId: string): RegisteredIntegrationProvider | undefined;

  /**
   * The registered provider erased from this typed definition (identity), or
   * `undefined` when that definition object was never registered.
   */
  getProviderByDefinition(
    definition: object
  ): RegisteredIntegrationProvider | undefined;

  /** Check if a provider is registered */
  hasProvider(qualifiedId: string): boolean;

  /** Get the JSON Schema for a provider's connection config (if any) */
  getProviderConnectionSchema(
    qualifiedId: string
  ): Record<string, unknown> | undefined;
}

/**
 * Create a new integration provider registry instance.
 */
export function createIntegrationProviderRegistry(): IntegrationProviderRegistry {
  const providers = new Map<string, RegisteredIntegrationProvider>();
  const byDefinition = new WeakMap<object, RegisteredIntegrationProvider>();
  const connectionSchemas = new Map<string, Record<string, unknown>>();

  return {
    register(
      provider: ErasedIntegrationProvider,
      pluginMetadata: PluginMetadata
    ): void {
      const qualifiedId = `${pluginMetadata.pluginId}.${provider.id}`;

      const registered: RegisteredIntegrationProvider = {
        ...provider,
        qualifiedId,
        ownerPluginId: pluginMetadata.pluginId,
      };

      providers.set(qualifiedId, registered);
      byDefinition.set(provider.definition, registered);

      if (provider.config) {
        // Load-time guard: every x-secret credential field must carry a stable,
        // unique x-secret-id (secret({ id })), or its extracted secret would
        // mis-key/orphan on the connection scope.
        enforceConfigBounds({
          label: `integration provider:${qualifiedId}`,
          schema: provider.config.schema,
        });
        validateSecretIds({
          schema: provider.config.schema,
          label: `connection:${qualifiedId}`,
        });
        const connectionJsonSchema = toJsonSchema(
          provider.config.schema
        );
        connectionSchemas.set(qualifiedId, connectionJsonSchema);
      }
    },

    getProviders(): RegisteredIntegrationProvider[] {
      return [...providers.values()];
    },

    getProvider(qualifiedId: string): RegisteredIntegrationProvider | undefined {
      return providers.get(qualifiedId);
    },

    getProviderByDefinition(
      definition: object
    ): RegisteredIntegrationProvider | undefined {
      return byDefinition.get(definition);
    },

    hasProvider(qualifiedId: string): boolean {
      return providers.has(qualifiedId);
    },

    getProviderConnectionSchema(
      qualifiedId: string
    ): Record<string, unknown> | undefined {
      return connectionSchemas.get(qualifiedId);
    },
  };
}
