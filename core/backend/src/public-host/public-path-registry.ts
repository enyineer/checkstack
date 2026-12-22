import {
  createOwnedRegistry,
  type ExtensionPointFactory,
  type PublicPathExtensionPoint,
} from "@checkstack/backend-api";

export interface PublicPathRegistry {
  /** The extension-point factory plugins call (bound per plugin). */
  extensionPoint: ExtensionPointFactory<PublicPathExtensionPoint>;
  /** The registered path prefixes, in registration order. */
  prefixes(): string[];
}

/**
 * The platform-owned registry of same-origin public path prefixes. Built on
 * `createOwnedRegistry` keyed by the prefix itself: two plugins claiming the
 * same prefix throws naming both, and an uninstalled plugin's prefixes leave
 * `/api/config`.
 */
export function createPublicPathRegistry(): PublicPathRegistry {
  // A path prefix is a URL, not a plugin-qualified id; ids are taken as given.
  const prefixes = createOwnedRegistry<{ pathPrefix: string }>({
    name: "core.publicPath",
    idMode: "global", notNamespaced: "the id is a URL prefix",
    idOf: (def) => def.pathPrefix,
  });
  return {
    extensionPoint: ({ plugin }) => ({
      register: ({ pathPrefix }) => {
        prefixes.register({ owner: plugin, definition: { pathPrefix } });
      },
      unregister: ({ pathPrefix }) => {
        if (prefixes.getEntry(pathPrefix)?.ownerPluginId === plugin.pluginId) {
          prefixes.unregister({ id: pathPrefix });
        }
      },
    }),
    prefixes: () => prefixes.ids(),
  };
}
