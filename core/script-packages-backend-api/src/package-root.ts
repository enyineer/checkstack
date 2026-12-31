import { pluginMetadata } from "@checkstack/script-packages-common";
import { createServiceRef } from "@checkstack/backend-api";

/**
 * Where a script finds the npm packages an admin added.
 *
 *  - `none`: there are no packages to offer. Run the script without a
 *    resolution root.
 *  - `ready`: pass `root` to the script runner as its `resolutionRoot`, so
 *    `import "<pkg>"` resolves.
 *  - `notReady`: packages are set up, but this host has not finished
 *    installing them. Fail the run with `reason`; never run it against an old
 *    or missing tree.
 */
export type ScriptPackageRoot =
  | { mode: "none" }
  | { mode: "ready"; root: string }
  | { mode: "notReady"; reason: string };

/** Which package set {@link ScriptPackageRootService.resolve} answers for. */
export type ScriptPackageSet =
  /**
   * The set the admin configured. `notReady` until this host has it: for work
   * that must not run with an older version of a package.
   */
  | "configured"
  /**
   * Whatever set this host has now, also while a newer one is being installed.
   * Never `notReady`: for recurring work that should not pause for an update.
   */
  | "installed";

/**
 * Finds the installed npm packages on THIS host. It answers on a core
 * instance and on a satellite, so a plugin that runs scripts uses one code
 * path for both. It waits for an installation in progress before it gives up.
 */
export interface ScriptPackageRootService {
  resolve(args: { set: ScriptPackageSet }): Promise<ScriptPackageRoot>;
}

/** Depend on it with `deps: { packages: scriptPackageRootRef }`. */
export const scriptPackageRootRef = createServiceRef<ScriptPackageRootService>({ plugin: pluginMetadata, id: "packageRoot" });
