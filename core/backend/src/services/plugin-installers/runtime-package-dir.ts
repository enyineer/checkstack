import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * A runtime plugin's files live in this pod's own `runtimeDir/node_modules`.
 * That directory is pod-local disk, not shared state: every pod installs into
 * its own copy and removes its own copy, driven by the install / deregistration
 * broadcasts. The shared `plugins` row stays the source of truth for WHICH
 * version is installed; the disk is only a cache of it.
 */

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

/**
 * Delete an uninstalled package's files from this pod's runtime dir, and its
 * scope directory once empty. Missing files are not an error.
 */
export function removeRuntimePackage({
  runtimeDir,
  packageName,
}: {
  runtimeDir: string;
  packageName: string;
}): void {
  const pkgDir = runtimePackageDir({ runtimeDir, packageName });
  fs.rmSync(pkgDir, { recursive: true, force: true });
  if (packageName.startsWith("@")) {
    const scopeDir = path.dirname(pkgDir);
    if (fs.existsSync(scopeDir) && fs.readdirSync(scopeDir).length === 0) {
      fs.rmdirSync(scopeDir);
    }
  }
}
