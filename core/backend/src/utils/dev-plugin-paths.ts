import fs from "node:fs";
import path from "node:path";
import { backendEntryFile, hasBackendPart } from "@checkstack/common/host";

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

/** The npm package name of the plugin at `packageDir`, or `undefined` without one. */
export function readPackageName({
  packageDir,
  readFile = (file) => fs.readFileSync(file, "utf8"),
}: {
  packageDir: string;
  readFile?: (file: string) => string;
}): string | undefined {
  try {
    const pkg = JSON.parse(readFile(path.join(packageDir, "package.json"))) as {
      name?: unknown;
    };
    return typeof pkg.name === "string" ? pkg.name : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether the package under development has a backend module to load. A
 * directory without a readable `package.json` counts as one: the import then
 * reports what is wrong with it.
 */
export function hasDevBackendPart({
  pluginDir,
  readFile = (file) => fs.readFileSync(file, "utf8"),
}: {
  pluginDir: string;
  readFile?: (file: string) => string;
}): boolean {
  try {
    const pkg = JSON.parse(readFile(path.join(pluginDir, "package.json"))) as {
      checkstack?: { type?: string };
    };
    const type = pkg.checkstack?.type;
    return type === undefined || hasBackendPart({ type });
  } catch {
    return true;
  }
}
