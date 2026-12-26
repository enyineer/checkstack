import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pluginError } from "@checkstack/common/host";
import { z } from "zod";
import { findUnsharedHostPackages } from "./host-packages";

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
    throw pluginError({
      code: "CSP705",
      message: `Invalid package name: ${packageName}. Use a name npm accepts.`,
    });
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
 * Whether the package must be (re)installed before loading: it is missing, the
 * files on disk are another version than the `plugins` row records (left from
 * an earlier install this pod never removed), or it does not share the
 * platform's packages (installed by a release that still gave plugins their own
 * copies, or by one whose packages were elsewhere).
 */
export function needsRuntimeInstall({
  pkgDir,
  version,
  digest,
}: {
  pkgDir: string;
  version: string;
  /** The digest the row pins: a rebuilt package can keep its version. */
  digest?: string | null;
}): boolean {
  if (installedPackageVersion({ pkgDir }) !== version) return true;
  if (digest && readInstallDigest({ pkgDir }) !== digest) return true;
  return findUnsharedHostPackages({ pkgDir }).length > 0;
}

const DIGEST_FILE = ".checkstack-digest";

/** Remember which package file an installed directory was unpacked from. */
export function writeInstallDigest({
  pkgDir,
  digest,
}: {
  pkgDir: string;
  digest: string;
}): void {
  fs.writeFileSync(path.join(pkgDir, DIGEST_FILE), digest);
}

function readInstallDigest({ pkgDir }: { pkgDir: string }): string | undefined {
  const file = path.join(pkgDir, DIGEST_FILE);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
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
    throw pluginError({
      code: "CSP719",
      message: `Plugin package '${packageName}' is missing from its install at ${storeRoot}. Install it again.`,
    });
  }
  fs.rmSync(pkgDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(pkgDir), { recursive: true });
  fs.symlinkSync(path.relative(path.dirname(pkgDir), target), pkgDir, "dir");
}

/**
 * Remember which install the packages are linked to, and keep its files while
 * another one takes over. `restore` links them back; `release` lets the files
 * go once nothing links to them.
 */
export function pinRuntimePackages({
  runtimeDir,
  packageNames,
}: {
  runtimeDir: string;
  packageNames: readonly string[];
}): { restore: () => void; release: () => void } {
  const storeDir = path.join(path.resolve(runtimeDir), STORE_DIR);
  const pinned = packageNames.flatMap((packageName) => {
    const pkgDir = runtimePackageDir({ runtimeDir, packageName });
    if (!fs.existsSync(pkgDir)) return [];
    const target = fs.realpathSync(pkgDir);
    const relative = path.relative(fs.realpathSync(storeDir), target);
    if (relative.startsWith("..")) return [];
    const storeRoot = path.join(storeDir, relative.split(path.sep)[0]!);
    return [{ packageName, storeRoot }];
  });
  for (const { storeRoot } of pinned) inflightStoreRoots.add(storeRoot);
  return {
    restore: () => {
      for (const { packageName, storeRoot } of pinned) {
        linkRuntimePackage({ runtimeDir, packageName, storeRoot });
      }
    },
    release: () => {
      for (const { storeRoot } of pinned) inflightStoreRoots.delete(storeRoot);
      pruneRuntimeStore({ runtimeDir });
    },
  };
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
