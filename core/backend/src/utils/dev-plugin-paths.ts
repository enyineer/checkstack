import fs from "node:fs";
import path from "node:path";
import { backendEntryFile } from "@checkstack/common";

/**
 * The package root (the directory holding `package.json`, and so the plugin's
 * `drizzle/` folder) of a plugin module file, found by walking up from the
 * module. Used by the dev server to run the migrations of the platform
 * plugins it co-loads: they are imported by file path, so their root is not
 * known otherwise, and without their migrations a fresh database (for example
 * the embedded one) has none of their tables.
 */
export function findPackageRoot({
  modulePath,
  exists = (candidate) => fs.existsSync(candidate),
}: {
  modulePath: string;
  exists?: (candidate: string) => boolean;
}): string | undefined {
  let dir = path.dirname(modulePath);
  for (;;) {
    if (exists(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * The module the dev server imports for the plugin under development.
 *
 * `CHECKSTACK_DEV_PLUGIN_PATH` is the plugin's package directory. A package of
 * the three-package form is imported through its own `main`; a single-package
 * plugin (`checkstack.type: "plugin"`) has no `main` and is imported through
 * its `./backend` entry point.
 */
export function resolveDevPluginModule({
  pluginDir,
  readFile = (file) => fs.readFileSync(file, "utf8"),
  exists = (candidate) => fs.existsSync(candidate),
}: {
  pluginDir: string;
  readFile?: (file: string) => string;
  exists?: (candidate: string) => boolean;
}): string {
  const pkgPath = path.join(pluginDir, "package.json");
  if (!exists(pkgPath)) return pluginDir;
  const pkg = JSON.parse(readFile(pkgPath)) as Record<string, unknown>;
  if ((pkg.checkstack as { type?: string } | undefined)?.type !== "plugin") {
    return pluginDir;
  }
  const entry = backendEntryFile({ pkg });
  return entry ? path.join(pluginDir, entry) : pluginDir;
}
