/**
 * URLs of a plugin's built frontend assets (its Module Federation remote),
 * served by the backend from the installed package's `dist/`:
 *
 * - `/assets/plugins/<package>/@<version>/<file>` for a remote built with a
 *   version in its base (every remote built by `defineFederationRemote`);
 * - `/assets/plugins/<package>/<file>` for one built before that.
 *
 * The version segment gives every version its own URLs. A browser keeps every
 * module it imported for the life of the page, keyed by URL, so a plugin
 * reinstalled at another version must load from new URLs or the page keeps
 * running the old code.
 */

const ASSET_PREFIX = "/assets/plugins/";
const VERSION_MARKER = "@";

/**
 * The asset base a remote is built with and served under, ending in `/`.
 * Without `version`, the unversioned base of older builds.
 */
export function pluginAssetBase({
  packageName,
  version,
}: {
  packageName: string;
  version?: string;
}): string {
  const base = `${ASSET_PREFIX}${packageName}/`;
  return version
    ? `${base}${VERSION_MARKER}${encodeURIComponent(version)}/`
    : base;
}

/** The parts of a plugin asset request path, or `undefined` when it is none. */
export interface PluginAssetPath {
  packageName: string;
  /** The version segment, when the URL carries one. */
  version?: string;
  /** The file under the package's `dist/`. */
  assetPath: string;
}

/**
 * Split a request path under `/assets/plugins/` into package name, optional
 * version and file. The package name is two segments when scoped (`@scope/x`).
 * Rejects path traversal and paths without a file.
 */
export function parsePluginAssetPath({
  requestPath,
}: {
  requestPath: string;
}): PluginAssetPath | undefined {
  if (!requestPath.startsWith(ASSET_PREFIX)) return undefined;
  const segments = requestPath
    .slice(ASSET_PREFIX.length)
    .split("/")
    .filter(Boolean);
  const nameLength = segments[0]?.startsWith("@") ? 2 : 1;
  if (segments.length <= nameLength) return undefined;
  const packageName = segments.slice(0, nameLength).join("/");
  let rest = segments.slice(nameLength);
  let version: string | undefined;
  if (rest[0]?.startsWith(VERSION_MARKER)) {
    try {
      version = decodeURIComponent(rest[0].slice(VERSION_MARKER.length));
    } catch {
      return undefined;
    }
    rest = rest.slice(1);
  }
  if (rest.length === 0 || rest.includes("..")) {
    return undefined;
  }
  return { packageName, version, assetPath: rest.join("/") };
}
