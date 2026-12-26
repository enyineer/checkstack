import type { PluginMetadata } from "@checkstack/common";
import { createOwnedRegistry } from "@checkstack/backend-api";
import { assertQualifiedBy } from "@checkstack/common";
import { isBuiltinTargetDimension } from "@checkstack/automation-common";
import type {
  AutomationTargetProvider,
} from "@checkstack/automation-backend-api";
import type { TargetDimension } from "@checkstack/automation-common";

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
  // Keyed by the dimension. The four built-ins (`systems`, `groups`,
  // `environments`, `teams`) are persisted under those short ids in every
  // stored target, so they keep them; every other dimension must be qualified
  // by its contributing plugin (`<pluginId>.<id>`), checked in `validate`. A
  // second provider for a dimension throws naming both plugins; uninstall
  // removes it.
  const providers = createOwnedRegistry<RegisteredTargetProvider>({
    name: "automation.targetProvider",
    idMode: "global", notNamespaced: "four built-in dimensions are bare, the rest is checked in validate",
    idOf: (registered) => registered.dimension,
    validate: ({ definition, owner }) => {
      if (isBuiltinTargetDimension(definition.dimension)) return;
      assertQualifiedBy({
        id: definition.dimension,
        pluginId: owner.pluginId,
        kind: "automation target dimension",
      });
    },
  });

  return {
    register(provider, pluginMetadata) {
      providers.register({
        owner: pluginMetadata,
        definition: {
          dimension: provider.id,
          ownerPluginId: pluginMetadata.pluginId,
          provider,
        },
      });
    },

    getProvider(dimension) {
      return providers.get(dimension)?.provider;
    },

    getProviders() {
      return providers.list();
    },

    hasProviders() {
      return providers.size > 0;
    },
  };
}
