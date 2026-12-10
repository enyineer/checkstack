/**
 * Module Federation remote naming, shared by the host's runtime loader and the
 * build-time `defineFederationRemote` so the two never disagree.
 */

/**
 * Remote name for a runtime plugin, derived deterministically from its npm
 * package name so the host and the plugin's federation config agree without
 * coordination. MF remote names must be identifier-safe.
 * e.g. `@acme/widget-frontend` -> `acme_widget_frontend`.
 */
export function mfRemoteName({ packageName }: { packageName: string }): string {
  return packageName.replace(/^@/, "").replaceAll(/[^a-zA-Z0-9]/g, "_");
}

/** Manifest URL the backend serves for a runtime plugin's MF remote. */
export function remoteEntryFor({
  packageName,
}: {
  packageName: string;
}): string {
  return `/assets/plugins/${packageName}/mf-manifest.json`;
}
