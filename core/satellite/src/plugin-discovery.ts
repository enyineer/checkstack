import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pluginCheckstackBlockSchema } from "@checkstack/common";
import { backendEntryFile } from "@checkstack/common/host";

/**
 * The SINGLE source of truth for which plugin packages the satellite loads
 * dynamically at runtime.
 *
 * A strategy or collector plugin opts in with `"checkstack": { "satellite":
 * true }` in its `package.json`. Nothing about its directory or package NAME
 * matters, so a third-party or runtime-installed strategy loads exactly like a
 * first-party one. The rule is consumed by BOTH:
 * - the runtime strategy loader (`strategy-loader.ts`), which scans the plugin
 *   roots and imports the matching packages, and
 * - the build-time image prune (`scripts/satellite-prune.logic.ts`), which must
 *   keep exactly those packages (as extra dependency-closure roots) so the image
 *   ships what the runtime will try to import.
 *
 * If these two ever disagreed the prune would delete a plugin the runtime needs
 * and the agent would crash-loop with `ENOENT` at startup. Keeping the rule
 * here, imported by both, makes that impossible.
 */

/** Whether a parsed `package.json` marks a plugin the satellite loads. */
export function isSatellitePluginPackage({
  pkg,
}: {
  pkg: Record<string, unknown>;
}): boolean {
  const block = pluginCheckstackBlockSchema.safeParse(pkg.checkstack);
  return block.success && block.data.satellite === true;
}

/** A plugin package the satellite found and will import. */
export interface DiscoveredSatellitePlugin {
  /** Package directory (absolute). */
  dir: string;
  /** The package name. */
  packageName: string;
  /** The absolute path of the backend module to import. */
  entry: string;
}

/**
 * Scan every directory in `roots` for packages that declare
 * `checkstack.satellite: true` and resolve their backend entry. A root that does
 * not exist is skipped (the loader tries several), a package whose
 * `package.json` cannot be read or declares no backend entry is skipped.
 */
export async function discoverSatellitePlugins({
  roots,
}: {
  roots: readonly string[];
}): Promise<DiscoveredSatellitePlugin[]> {
  const found = new Map<string, DiscoveredSatellitePlugin>();
  for (const root of roots) {
    let names: string[];
    try {
      names = await readdir(root);
    } catch {
      continue;
    }
    for (const name of names.toSorted()) {
      const dir = path.join(root, name);
      let pkg: Record<string, unknown>;
      try {
        pkg = JSON.parse(
          await readFile(path.join(dir, "package.json"), "utf8"),
        );
      } catch {
        continue;
      }
      if (!isSatellitePluginPackage({ pkg })) continue;
      const packageName = typeof pkg.name === "string" ? pkg.name : name;
      const entryFile = backendEntryFile({ pkg });
      if (entryFile === undefined || found.has(packageName)) continue;
      found.set(packageName, {
        dir,
        packageName,
        entry: path.resolve(dir, entryFile),
      });
    }
  }
  return [...found.values()];
}
