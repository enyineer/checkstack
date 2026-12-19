import {
  createOwnedRegistry,
  type ExtensionPointFactory,
} from "@checkstack/backend-api";
import type {
  PinnedArtifactExtensionPoint,
  PinnedArtifactProvider,
} from "@checkstack/outbound-proxy-backend-api";

/** What the owner keeps: one entry per registered provider. */
export interface PinnedArtifactRegistration {
  /** The qualified provider id (`<pluginId>.<id>`). */
  id: string;
  /** The contributing plugin. */
  owner: string;
  provider: PinnedArtifactProvider;
}

/**
 * Build the registry and the extension-point factory the owner registers.
 * Built on `createOwnedRegistry`: provider ids are qualified by the plugin, a
 * duplicate throws naming both plugins, and an uninstalled plugin's providers
 * leave. The implementation lives here, not in the contract package.
 */
export function createPinnedArtifactRegistry(): {
  /** The current registrations. */
  registrations: () => PinnedArtifactRegistration[];
  extensionPoint: ExtensionPointFactory<PinnedArtifactExtensionPoint>;
} {
  const providers = createOwnedRegistry<PinnedArtifactProvider>({
    name: "outbound-proxy.pinned-artifacts",
    idMode: "prefix",
  });
  return {
    registrations: () =>
      providers.entries().map((entry) => ({
        id: entry.id,
        owner: entry.ownerPluginId,
        provider: entry.definition,
      })),
    extensionPoint: ({ plugin }) => ({
      register(provider) {
        providers.register({ owner: plugin, definition: provider });
      },
      unregister({ id }) {
        const qualified = `${plugin.pluginId}.${id}`;
        if (providers.getEntry(qualified)?.ownerPluginId === plugin.pluginId) {
          providers.unregister({ id: qualified });
        }
      },
    }),
  };
}
