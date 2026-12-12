/**
 * One loaded plugin as the platform knows it. `firstParty` is true only for
 * plugins that ship with this repository (a `@checkstack/*` package that was
 * not installed from an external source).
 */
export interface LoadedPluginInfo {
  /** Package name, e.g. `@checkstack/catalog-backend`. */
  name: string;
  /** Which half of the plugin this row is. */
  type: "backend" | "frontend";
  firstParty: boolean;
}

/**
 * Read-only facts about the running platform that no single plugin owns.
 * Exposed as `coreServices.platformInfo` so platform plugins (e.g. usage
 * reporting) need not import `@checkstack/backend`.
 */
export interface PlatformInfo {
  /** The platform release version (the GitHub release tag / image tag). */
  readonly releaseVersion: string;
  /**
   * Every enabled backend and frontend plugin package, read from the shared
   * plugins table (a plugin with both halves appears twice).
   */
  listLoadedPlugins(): Promise<LoadedPluginInfo[]>;
}
