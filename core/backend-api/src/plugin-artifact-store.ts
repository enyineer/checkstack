/**
 * Persistent storage for plugin tarballs.
 *
 * Implementations must be **shared across all instances** so that a freshly
 * spun-up replica can recover any plugin that was installed at runtime
 * without re-fetching from the original source. The default implementation
 * uses a Postgres `plugin_artifacts` table (bytea); an S3 implementation
 * can drop in via env config later.
 *
 * Lifecycle:
 *   1. Originator's install handler calls `store(...)` after fetching the
 *      tarball from the source. This commits in the same DB transaction
 *      as the `plugins` row insert.
 *   2. Every instance handling the install broadcast (incl. originator)
 *      calls `fetch(...)` to get the tarball bytes, then runs `bun install`.
 *   3. On uninstall, originator calls `delete(...)` to drop the row.
 */
export interface PluginArtifactStore {
  store(input: {
    pluginName: string;
    version: string;
    /** `null` for single-package installs; `string` for bundle siblings. */
    bundleId?: string | null;
    tarball: Uint8Array;
  }): Promise<{ artifactId: string; contentHash: string }>;

  /**
   * Fetch by `(pluginName, version)`. Returns `undefined` if not present
   * (e.g. the artifact has been pruned but the `plugins` row still exists —
   * the caller is expected to fall back to refetching from the original
   * `PluginSource`).
   */
  fetch(input: {
    pluginName: string;
    version: string;
  }): Promise<{ tarball: Uint8Array; contentHash: string } | undefined>;

  fetchById(artifactId: string): Promise<
    | {
        tarball: Uint8Array;
        contentHash: string;
        pluginName: string;
        version: string;
      }
    | undefined
  >;

  /**
   * Keep a file an administrator uploaded, until it is installed (or a day has
   * passed). It is kept apart from the packages of installed plugins: uploading
   * a file never touches what a running plugin is restored from.
   */
  storeUpload(input: { version: string; tarball: Uint8Array }): Promise<{
    artifactId: string;
    contentHash: string;
  }>;

  /**
   * Delete a plugin's artifacts: all of them (uninstall), or all but one
   * version (after an upgrade).
   */
  delete(input: { pluginName: string; exceptVersion?: string }): Promise<void>;

  /** Hard cap (in bytes) the store will accept. Used for UI feedback. */
  readonly maxArtifactSize: number;
}
