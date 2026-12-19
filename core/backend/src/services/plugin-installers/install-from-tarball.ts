import { type InstalledArtifact } from "@checkstack/backend-api/host";
import path from "node:path";
import fs from "node:fs/promises";
import os from "node:os";
import { exec } from "node:child_process";
import { promisify } from "node:util";

import { rootLogger } from "../../logger";
import { extractPackageJson } from "./tarball-utils";
import {
  createStoreRoot,
  linkRuntimePackage,
  pruneRuntimeStore,
  releaseStoreRoot,
} from "./runtime-package-dir";

const execAsync = promisify(exec);

/**
 * Shared post-fetch installer used by every per-source installer.
 *
 * Installs one package into the runtime dir the same way a bundle is
 * installed (throwaway root, then an additive merge into
 * `runtimeDir/node_modules`). Lifecycle scripts are blocked by default
 * (`--ignore-scripts`); plugins can opt in via
 * `package.json#checkstack.allowInstallScripts: true` — surfaced in the
 * install warning UI.
 */
export async function installFromArtifact({
  tarball,
  pluginName,
  allowInstallScripts,
  runtimeDir,
}: {
  tarball: Uint8Array;
  pluginName: string;
  allowInstallScripts?: boolean;
  runtimeDir: string;
}): Promise<InstalledArtifact> {
  // Same path as a bundle: install into its own store root, then link into
  // `runtimeDir/node_modules`. Running `bun install <tgz> --cwd runtimeDir`
  // in place does NOT install into runtimeDir when it has no package.json:
  // bun walks up to the nearest package.json (the Docker image's /app, or
  // core/backend in the monorepo) and installs THERE, so the package never
  // appears under runtimeDir and the load fails.
  const [installed] = await installBundleFromArtifacts({
    packages: [{ tarball, pluginName }],
    allowInstallScripts,
    runtimeDir,
  });
  return installed;
}

/**
 * Install every package of a multi-package bundle so that intra-bundle
 * dependencies (a sibling depending on `@scope/other-sibling`) resolve from
 * the co-shipped tarballs instead of being fetched from a registry — those
 * siblings live inside the bundle and are typically not published anywhere.
 *
 * `bun install a.tgz b.tgz` does NOT make one CLI-provided tarball satisfy
 * another's named dependency range; bun still resolves `@scope/sibling@^x`
 * against the registry and 404s. The reliable mechanism is a throwaway
 * manifest that lists every sibling as a `file:` dependency AND pins every
 * sibling name in `overrides` to that same `file:` tarball, so any sibling's
 * range is forced to the local tarball. External deps (`@checkstack/*` and
 * their transitive deps) still resolve from the registry as normal.
 *
 * Each install gets its own store root under `runtimeDir/.store` (a
 * manifest-driven install into the shared dir would PRUNE it down to just this
 * bundle), and `runtimeDir/node_modules/<package>` is linked into it for every
 * plugin package. The new real paths make the process import the new code
 * fresh; see `runtime-package-dir.ts`. The previous install's root is pruned
 * once nothing links to it.
 *
 * `allowInstallScripts` is bundle-wide: `--ignore-scripts` is all-or-nothing
 * for one command, so callers pass the primary package's opt-in (the package
 * the operator chose to trust).
 */
export async function installBundleFromArtifacts({
  packages,
  allowInstallScripts,
  runtimeDir,
}: {
  packages: Array<{ tarball: Uint8Array; pluginName: string }>;
  allowInstallScripts?: boolean;
  runtimeDir: string;
}): Promise<InstalledArtifact[]> {
  if (packages.length === 0) {
    throw new Error("installBundleFromArtifacts: no packages to install");
  }
  await fs.mkdir(runtimeDir, { recursive: true });

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "checkstack-bundle-"));
  const rootDir = createStoreRoot({
    runtimeDir,
    label: packages[0].pluginName,
  });
  let linked = false;
  try {
    const stageDir = path.join(tmpDir, "stage");
    await fs.mkdir(stageDir, { recursive: true });

    // Stage each tarball and validate its name up front.
    const dependencies: Record<string, string> = {};
    const overrides: Record<string, string> = {};
    for (const [i, pkg] of packages.entries()) {
      const expected = await extractPackageJson(pkg.tarball);
      if (expected.name !== pkg.pluginName) {
        throw new Error(
          `Tarball name mismatch: expected '${pkg.pluginName}', got '${expected.name}'`,
        );
      }
      const tarPath = path.join(stageDir, `pkg-${i}.tgz`);
      await fs.writeFile(tarPath, pkg.tarball);
      const fileSpecifier = `file:${tarPath}`;
      dependencies[expected.name] = fileSpecifier;
      overrides[expected.name] = fileSpecifier;
    }

    await fs.writeFile(
      path.join(rootDir, "package.json"),
      JSON.stringify(
        { name: "_checkstack-bundle-install", version: "0.0.0", dependencies, overrides },
        undefined,
        2,
      ),
    );

    const ignoreScripts = allowInstallScripts ? "" : "--ignore-scripts";
    const cmd =
      `bun install --cwd "${rootDir}" --no-save ${ignoreScripts}`.trim();
    rootLogger.info(`📦 Running (bundle): ${cmd}`);
    const { stderr } = await execAsync(cmd);
    if (stderr) rootLogger.debug(stderr);

    // Link each plugin package to this install. Its dependencies stay inside
    // the store root and resolve from there (Node resolution follows the real
    // path), so they never collide with another plugin's.
    for (const pkg of packages) {
      linkRuntimePackage({
        runtimeDir,
        packageName: pkg.pluginName,
        storeRoot: rootDir,
      });
    }
    linked = true;
    const destModules = path.join(runtimeDir, "node_modules");

    const installed: InstalledArtifact[] = [];
    for (const pkg of packages) {
      const pkgDir = path.join(destModules, pkg.pluginName);
      const installedPkgJson = JSON.parse(
        await fs.readFile(path.join(pkgDir, "package.json"), "utf8"),
      );
      installed.push({
        name: installedPkgJson.name,
        path: pkgDir,
        version: installedPkgJson.version,
      });
    }
    return installed;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
    releaseStoreRoot({ storeRoot: rootDir });
    if (!linked) await fs.rm(rootDir, { recursive: true, force: true });
    // The install this one replaced is unlinked now: drop its files.
    pruneRuntimeStore({ runtimeDir });
  }
}
