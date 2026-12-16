import type { ExtensionPointFactory } from "@checkstack/backend-api";
import type {
  SystemHubContributor,
  SystemHubExtensionPoint,
} from "@checkstack/catalog-backend-api";

/** A registered contributor plus the plugin that contributed it. */
export interface RegisteredSystemHubContributor {
  contributor: SystemHubContributor;
  pluginId: string;
}

/**
 * In-memory registry of hub contributors. This is boot-time CODE registration
 * (every pod registers the same contributors from the same plugins), not data,
 * so it is identical on every pod by construction.
 */
export interface SystemHubRegistry {
  extensionPoint: ExtensionPointFactory<SystemHubExtensionPoint>;
  list(): RegisteredSystemHubContributor[];
}

export function createSystemHubRegistry(): SystemHubRegistry {
  const contributors = new Map<string, RegisteredSystemHubContributor>();
  return {
    extensionPoint: ({ plugin }) => ({
      register(contributor: SystemHubContributor) {
        if (contributors.has(contributor.sourceId)) {
          throw new Error(
            `System hub source "${contributor.sourceId}" is already contributed (by ${contributors.get(contributor.sourceId)?.pluginId}); plugin ${plugin.pluginId} tried again`,
          );
        }
        contributors.set(contributor.sourceId, {
          contributor,
          pluginId: plugin.pluginId,
        });
      },
    }),
    list: () => [...contributors.values()],
  };
}
