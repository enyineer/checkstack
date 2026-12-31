import type { PluginMetadata } from "@checkstack/common";
import {
  createOwnedRegistry,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import { toJsonSchema, validateSecretIds } from "@checkstack/common";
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
   * Register an integration provider, erased by `eraseIntegrationProvider`.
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
 * Create a new integration provider registry instance. Built on
 * `createOwnedRegistry`: a duplicate provider id throws naming both plugins, and
 * an uninstalled plugin's providers (plus their derived connection schemas)
 * are removed.
 */
export function createIntegrationProviderRegistry(): IntegrationProviderRegistry {
  // Derived state, kept in step with the owned registry through `onRemoved`.
  const registeredById = new Map<string, RegisteredIntegrationProvider>();
  const byDefinition = new WeakMap<object, RegisteredIntegrationProvider>();
  const connectionSchemas = new Map<string, Record<string, unknown>>();

  const providers = createOwnedRegistry<ErasedIntegrationProvider>({
    name: "integration.provider",
    idMode: "prefix",
    validate: ({ definition, id }) => {
      // Load-time guard: every x-secret credential field must carry a stable,
      // unique x-secret-id (secret({ id })), or its extracted secret would
      // mis-key/orphan on the connection scope.
      enforceConfigBounds({
        label: `integration provider:${id}`,
        schema: definition.config.schema,
      });
      validateSecretIds({
        schema: definition.config.schema,
        label: `connection of ${id}`,
      });
    },
    onRemoved: (entry) => {
      registeredById.delete(entry.id);
      connectionSchemas.delete(entry.id);
      byDefinition.delete(entry.definition.definition);
    },
  });

  return {
    register(
      provider: ErasedIntegrationProvider,
      pluginMetadata: PluginMetadata
    ): void {
      const entry = providers.register({
        owner: pluginMetadata,
        definition: provider,
      });
      const registered: RegisteredIntegrationProvider = {
        ...provider,
        qualifiedId: entry.id,
        ownerPluginId: entry.ownerPluginId,
      };
      registeredById.set(entry.id, registered);
      byDefinition.set(provider.definition, registered);
      connectionSchemas.set(entry.id, toJsonSchema(provider.config.schema));
    },

    getProviders(): RegisteredIntegrationProvider[] {
      return [...registeredById.values()];
    },

    getProvider(qualifiedId: string): RegisteredIntegrationProvider | undefined {
      return registeredById.get(qualifiedId);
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
