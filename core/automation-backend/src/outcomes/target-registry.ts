import type { PluginMetadata } from "@checkstack/common";
import type {
  AutomationTargetProvider,
  TargetDimension,
} from "./outcome-types";

/**
 * A registered provider plus the plugin that contributed it. The provider is
 * kept as-is (not spread) so a class-based provider keeps its methods.
 */
export interface RegisteredTargetProvider {
  dimension: TargetDimension;
  ownerPluginId: string;
  provider: AutomationTargetProvider;
}

/**
 * Registry of target providers contributed through
 * `automationTargetProviderExtensionPoint`: at most one provider per
 * dimension. A second provider for the same dimension is a programming error
 * and throws at registration.
 */
export interface TargetProviderRegistry {
  register(
    provider: AutomationTargetProvider,
    pluginMetadata: PluginMetadata,
  ): void;
  getProvider(dimension: TargetDimension): AutomationTargetProvider | undefined;
  getProviders(): RegisteredTargetProvider[];
  /** True when at least one dimension has a provider. */
  hasProviders(): boolean;
}

export function createTargetProviderRegistry(): TargetProviderRegistry {
  const providers = new Map<TargetDimension, RegisteredTargetProvider>();

  return {
    register(provider, pluginMetadata) {
      const existing = providers.get(provider.dimension);
      if (existing) {
        throw new Error(
          `Target dimension "${provider.dimension}" already has a provider from ${existing.ownerPluginId}; ${pluginMetadata.pluginId} cannot register a second one.`,
        );
      }
      providers.set(provider.dimension, {
        dimension: provider.dimension,
        ownerPluginId: pluginMetadata.pluginId,
        provider,
      });
    },

    getProvider(dimension) {
      return providers.get(dimension)?.provider;
    },

    getProviders() {
      return [...providers.values()];
    },

    hasProviders() {
      return providers.size > 0;
    },
  };
}
