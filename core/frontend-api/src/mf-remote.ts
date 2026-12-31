import { pluginAssetBase } from "@checkstack/common/host";

/**
 * Module Federation remote naming, shared by the host's runtime loader and the
 * build-time `defineFederationRemote` so the two never disagree.
 */

/**
 * Manifest URL the backend serves for a runtime plugin's MF remote. With the
 * installed `version`, the URL is that version's own (see `pluginAssetBase`),
 * so a plugin reinstalled at another version loads fresh code in an open page.
 */
export function remoteEntryFor({
  packageName,
  version,
}: {
  packageName: string;
  version?: string;
}): string {
  return `${pluginAssetBase({ packageName, version })}mf-manifest.json`;
}
