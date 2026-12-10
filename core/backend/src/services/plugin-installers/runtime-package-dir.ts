import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * A runtime plugin's files live in this pod's own `runtimeDir/node_modules`.
 * That directory is pod-local disk, not shared state: every pod installs into
 * its own copy and removes its own copy, driven by the install / deregistration
 * broadcasts. The shared `plugins` row stays the source of truth for WHICH
 * version is installed; the disk is only a cache of it.
 *
 * Layout: every install goes into its OWN store root,
 * `runtimeDir/.store/<label>-<unique>/node_modules`, and
 * `runtimeDir/node_modules/<package>` is a symlink into it. Bun caches an
 * imported module by its real path, so a reinstall (another version, or the
 * same one again) gets new real paths and is imported fresh, together with its
 * own dependencies, instead of the copy the process already holds. Every reader
 * of `runtimeDir/node_modules/<package>` (asset serving, version checks) follows
 * the symlink unchanged. Separate roots also keep two plugins' dependencies
 * apart, so one plugin's `lodash@4` never overwrites another's `lodash@3`.
 */

const STORE_DIR = ".store";

/**
 * Store roots of installs running in this process: a prune must never delete
 * a root whose `bun install` has not linked its packages yet. Pod-local
 * bookkeeping of this pod's own disk, never shared state.
 */
const inflightStoreRoots = new Set<string>();

const packageJsonVersionSchema = z.object({ version: z.string() });

/** The directory a package is installed in under `runtimeDir`. */
export function runtimePackageDir({
  runtimeDir,
  packageName,
}: {
  runtimeDir: string;
  packageName: string;
}): string {
  const nodeModules = path.resolve(runtimeDir, "node_modules");
  const pkgDir = path.resolve(nodeModules, packageName);
  // A package name can never point outside node_modules (`..`, absolute).
  if (!pkgDir.startsWith(nodeModules + path.sep)) {
    throw new Error(`Invalid package name: ${packageName}`);
  }
  return pkgDir;
}

/** The version in the installed package's `package.json`, if it is there. */
export function installedPackageVersion({
  pkgDir,
}: {
  pkgDir: string;
}): string | undefined {
  const pkgJsonPath = path.join(pkgDir, "package.json");
  if (!fs.existsSync(pkgJsonPath)) return undefined;
  const parsed = packageJsonVersionSchema.safeParse(
    JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")),
  );
  return parsed.success ? parsed.data.version : undefined;
}

/**
 * Whether the package must be (re)installed before loading: it is missing, or
 * the files on disk are another version than the `plugins` row records (left
 * from an earlier install this pod never removed).
 */
export function needsRuntimeInstall({
  pkgDir,
  version,
}: {
  pkgDir: string;
  version: string;
}): boolean {
  return installedPackageVersion({ pkgDir }) !== version;
}

/** Remove a package's entry (symlink or directory) and its emptied scope. */
function unlinkRuntimePackage({ pkgDir }: { pkgDir: string }): void {
  fs.rmSync(pkgDir, { recursive: true, force: true });
  const scopeDir = path.dirname(pkgDir);
  if (
    path.basename(scopeDir).startsWith("@") &&
    fs.existsSync(scopeDir) &&
    fs.readdirSync(scopeDir).length === 0
  ) {
    fs.rmdirSync(scopeDir);
  }
}

/**
 * Delete an uninstalled package from this pod's runtime dir: its link, its
 * scope directory once empty, and its store root once no package links to it.
 * Missing files are not an error.
 */
export function removeRuntimePackage({
  runtimeDir,
  packageName,
}: {
  runtimeDir: string;
  packageName: string;
}): void {
  unlinkRuntimePackage({
    pkgDir: runtimePackageDir({ runtimeDir, packageName }),
  });
  pruneRuntimeStore({ runtimeDir });
}

/**
 * A new, empty store root for one install, marked in progress until
 * `releaseStoreRoot`. `label` only makes the directory recognizable.
 */
export function createStoreRoot({
  runtimeDir,
  label,
}: {
  runtimeDir: string;
  label: string;
}): string {
  const safeLabel = label.replaceAll(/[^a-zA-Z0-9.-]+/g, "_").slice(0, 60);
  const storeRoot = path.join(
    path.resolve(runtimeDir),
    STORE_DIR,
    `${safeLabel}-${randomUUID()}`,
  );
  fs.mkdirSync(storeRoot, { recursive: true });
  inflightStoreRoots.add(storeRoot);
  return storeRoot;
}

/** Mark an install finished, so a prune may delete its root once unlinked. */
export function releaseStoreRoot({ storeRoot }: { storeRoot: string }): void {
  inflightStoreRoots.delete(storeRoot);
}

/**
 * Point `runtimeDir/node_modules/<package>` at the package inside a store
 * root, replacing whatever was there (an older install's link, or a directory
 * from the previous copy-based layout).
 */
export function linkRuntimePackage({
  runtimeDir,
  packageName,
  storeRoot,
}: {
  runtimeDir: string;
  packageName: string;
  storeRoot: string;
}): void {
  const pkgDir = runtimePackageDir({ runtimeDir, packageName });
  const target = path.join(storeRoot, "node_modules", packageName);
  if (!fs.existsSync(path.join(target, "package.json"))) {
    throw new Error(`${packageName} is not in the install at ${storeRoot}`);
  }
  fs.rmSync(pkgDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(pkgDir), { recursive: true });
  fs.symlinkSync(path.relative(path.dirname(pkgDir), target), pkgDir, "dir");
}

/** The real paths every package link in `runtimeDir/node_modules` points to. */
function linkedTargets({ runtimeDir }: { runtimeDir: string }): string[] {
  const nodeModules = path.join(runtimeDir, "node_modules");
  if (!fs.existsSync(nodeModules)) return [];
  const targets: string[] = [];
  const collect = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        try {
          targets.push(fs.realpathSync(entryPath));
        } catch {
          // A dangling link points at nothing to keep.
        }
      } else if (entry.isDirectory() && entry.name.startsWith("@")) {
        collect(entryPath);
      }
    }
  };
  collect(nodeModules);
  return targets;
}

/**
 * Delete every store root that no package links to and no install in this
 * process is still writing: what an uninstall or a reinstall left behind.
 */
export function pruneRuntimeStore({ runtimeDir }: { runtimeDir: string }): void {
  const storeDir = path.join(path.resolve(runtimeDir), STORE_DIR);
  if (!fs.existsSync(storeDir)) return;
  const realStoreDir = fs.realpathSync(storeDir);
  const targets = linkedTargets({ runtimeDir });
  for (const name of fs.readdirSync(storeDir)) {
    const storeRoot = path.join(storeDir, name);
    if (inflightStoreRoots.has(storeRoot)) continue;
    const realRoot = path.join(realStoreDir, name) + path.sep;
    if (targets.some((target) => target.startsWith(realRoot))) continue;
    fs.rmSync(storeRoot, { recursive: true, force: true });
  }
}
