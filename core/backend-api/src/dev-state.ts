import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

/**
 * Where a development backend keeps its on-disk caches: runtime plugin
 * installs and the script-package store.
 *
 * Both are full `node_modules` trees (tens of thousands of files) rebuilt from
 * the database on boot. Inside the checkout, every install and uninstall makes
 * the dev frontend's file watcher process each of those files, which stalls
 * Vite for many seconds. So development keeps them in the user cache instead,
 * one folder per checkout and instance namespace (the PR preview runs next to
 * dev with its own). Production is unaffected: it sets the paths itself or
 * uses the defaults under the backend's working directory.
 */
export interface DevStatePaths {
  /** `<cache>/checkstack/dev/<checkout>/<namespace>` */
  root: string;
  runtimePluginsDir: string;
  dataDir: string;
}

export function devStatePaths({
  repoRoot,
  namespace,
  env = process.env,
  homeDir = os.homedir(),
}: {
  /** Absolute path of the checkout (the monorepo root). */
  repoRoot: string;
  /** The instance namespace; empty for the default instance. */
  namespace: string;
  env?: Record<string, string | undefined>;
  homeDir?: string;
}): DevStatePaths {
  const cacheHome = env.XDG_CACHE_HOME?.trim() || path.join(homeDir, ".cache");
  const resolvedRoot = path.resolve(repoRoot);
  const checkout = `${path.basename(resolvedRoot)}-${createHash("sha256")
    .update(resolvedRoot)
    .digest("hex")
    .slice(0, 10)}`;
  const root = path.join(
    cacheHome,
    "checkstack",
    "dev",
    checkout,
    namespace || "default",
  );
  return {
    root,
    runtimePluginsDir: path.join(root, "runtime_plugins"),
    dataDir: path.join(root, "data"),
  };
}

/** The env settings to add so the backend uses `paths`; explicit ones win. */
export function devStateEnvDefaults({
  env,
  paths,
}: {
  env: Record<string, string | undefined>;
  paths: DevStatePaths;
}): Record<string, string> {
  const defaults: Record<string, string> = {};
  const wanted = {
    CHECKSTACK_RUNTIME_PLUGINS_DIR: paths.runtimePluginsDir,
    CHECKSTACK_DATA_DIR: paths.dataDir,
  };
  for (const [key, value] of Object.entries(wanted)) {
    if (!env[key]?.trim()) defaults[key] = value;
  }
  return defaults;
}
