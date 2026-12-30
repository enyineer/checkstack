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
  /** Whether a request path is under a prefix that may be framed. */
  isFrameable(pathname: string): boolean;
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
  const frameable = createOwnedRegistry<{ pathPrefix: string }>({
    name: "core.publicPath.framing",
    idMode: "global", notNamespaced: "the id is a URL prefix",
    idOf: (def) => def.pathPrefix,
  });
  return {
    extensionPoint: ({ plugin }) => ({
      register: ({ pathPrefix }) => {
        prefixes.register({ owner: plugin, definition: { pathPrefix } });
      },
      allowFraming: ({ pathPrefix }) => {
        frameable.register({ owner: plugin, definition: { pathPrefix } });
      },
    }),
    prefixes: () => prefixes.ids(),
    isFrameable: (pathname) =>
      frameable
        .ids()
        .some(
          (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
        ),
  };
}
