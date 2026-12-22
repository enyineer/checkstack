import {
  createOwnedRegistry,
  type ExtensionPointFactory,
} from "@checkstack/backend-api";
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
  // The source id surfaces in `coverage` and in activity item ids and is not
  // persisted. It is verified against the contributing plugin (its id, or
  // `<pluginId>.<suffix>`), so a plugin cannot squat another's source. A
  // duplicate throws, naming both plugins; a source leaves on uninstall.
  const contributors = createOwnedRegistry<SystemHubContributor>({
    name: "catalog.systemHub",
    idMode: "global", notNamespaced: "the hub groups by its own contributor key",
    idOf: (contributor) => contributor.sourceId,
    validate: ({ id, owner }) => {
      if (id !== owner.pluginId && !id.startsWith(`${owner.pluginId}.`)) {
        throw new Error(
          `catalog.systemHub: plugin '${owner.pluginId}' registered source "${id}"; a source id must be "${owner.pluginId}" or start with "${owner.pluginId}.".`,
        );
      }
    },
  });
  return {
    extensionPoint: ({ plugin }) => ({
      register(contributor: SystemHubContributor) {
        contributors.register({
          owner: { pluginId: plugin.pluginId },
          definition: contributor,
        });
      },
    }),
    list: () =>
      contributors.entries().map((entry) => ({
        contributor: entry.definition,
        pluginId: entry.ownerPluginId,
      })),
  };
}
