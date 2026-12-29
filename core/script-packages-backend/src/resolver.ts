import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import type { PackageSpec } from "@checkstack/script-packages-common";
import type {
  Resolution,
  ResolvedPackage,
  Resolver,
} from "./install-service";
import { buildDependencies, buildStorePackageJson } from "./lockfile";
import { renderNpmrc, type NpmrcInput } from "./npmrc";
import { runBun, writeBunProject } from "./bun-command";
import { readBunLock } from "./parse-bun-lock";
import { registryUrlForName } from "./registry-client";
import { packEntries } from "./cache-archive";
import {
  findCacheEntry,
  findManifestSidecars,
  type CacheEntryLocation,
} from "./cache-layout";

/**
 * Concrete central-install {@link Resolver}.
 *
 * In an isolated scratch dir it writes the generated `package.json` +
 * `.npmrc` + a `bunfig.toml` that disables auto-install, runs `bun install`
 * against the (possibly internal) registry into a dedicated cache dir,
 * parses the resulting `bun.lock` for the manifest, then packs each
 * package's Bun cache entry into a content-addressed blob.
 *
 * Runs only on the elected installer. The auth token is written to the
 * scratch `.npmrc` and the whole scratch dir is removed afterwards; the
 * token is never logged.
 */

export interface CentralResolverOptions {
  /** Scratch dir for the resolve (created + removed per resolve). */
  scratchDir: string;
  /** Dedicated Bun cache dir to install into (the publish source). */
  cacheDir: string;
  /** Registry config (token already resolved from the secret store). */
  registry: NpmrcInput;
}

/**
 * Pack one cache entry with its registry metadata files. An entry whose name
 * only fits the registry it came from is packed under its portable name.
 */
async function packCacheEntry({
  cacheDir,
  stagingDir,
  name,
  location,
}: {
  cacheDir: string;
  stagingDir: string;
  name: string;
  location: CacheEntryLocation;
}): Promise<Uint8Array> {
  // Hosts running an earlier version still look versions up in these files.
  const sidecars = await findManifestSidecars({ cacheDir, name });
  const entryNames = [location.portableRelPath, ...sidecars];
  if (location.portableRelPath === location.relPath) {
    return packEntries({ parentDir: cacheDir, entryNames });
  }
  await rm(stagingDir, { recursive: true, force: true });
  const sources = [location.relPath, ...sidecars];
  for (const [index, source] of sources.entries()) {
    await cp(
      path.join(cacheDir, source),
      path.join(stagingDir, entryNames[index] ?? source),
      { recursive: true },
    );
  }
  return packEntries({ parentDir: stagingDir, entryNames });
}

export function createCentralResolver(
  options: CentralResolverOptions,
): Resolver {
  return {
    async resolve({
      packages,
      ignoreScripts,
    }: {
      packages: PackageSpec[];
      ignoreScripts: boolean;
    }): Promise<Resolution> {
      const { scratchDir, cacheDir, registry } = options;

      // No enabled packages → `bun install` writes no `bun.lock`, so reading
      // it would throw ENOENT and fail the install. Short-circuit to an empty
      // resolved set: an empty manifest yields totalSizeBytes 0 and a
      // deterministic empty-lockfile hash, ending the install in `ready`/0 MB.
      if (Object.keys(buildDependencies(packages)).length === 0) {
        return { packages: [], bunLock: null };
      }

      await rm(scratchDir, { recursive: true, force: true });
      await mkdir(cacheDir, { recursive: true });

      try {
        // From the moment the token-bearing `.npmrc` is written, the scratch
        // dir MUST be removed on every exit path - success OR throw - so the
        // plaintext registry token never lingers on disk.
        await writeBunProject({
          dir: scratchDir,
          packageJson: buildStorePackageJson(packages),
          npmrc: renderNpmrc(registry),
        });
        const { stderr, exitCode } = await runBun({
          args: ["install", ...(ignoreScripts ? ["--ignore-scripts"] : [])],
          cwd: scratchDir,
          cacheDir,
        });
        if (exitCode !== 0) {
          // Never include the .npmrc / token; only Bun's own stderr.
          throw new Error(
            `bun install failed (exit ${exitCode}): ${stderr.slice(0, 800)}`,
          );
        }

        const lock = readBunLock(
          await Bun.file(path.join(scratchDir, "bun.lock")).text(),
        );
        const resolved: ResolvedPackage[] = [];
        for (const { entry, required } of lock.packages) {
          const location = await findCacheEntry({
            cacheDir,
            name: entry.name,
            version: entry.version,
            registryUrl: registryUrlForName({ name: entry.name, registry }),
          });
          if (!location) {
            // The lockfile lists the builds for every system; Bun downloads
            // only the one for this system, and hosts skip the others too.
            if (!required) continue;
            throw new Error(
              `Resolved ${entry.name}@${entry.version} but its cache entry was not found; cannot publish blob.`,
            );
          }
          const blob = await packCacheEntry({
            cacheDir,
            stagingDir: path.join(scratchDir, ".pack"),
            name: entry.name,
            location,
          });
          resolved.push({ entry, blob });
        }

        return { packages: resolved, bunLock: lock.portable };
      } finally {
        // Best-effort: a cleanup failure must not mask the original outcome.
        await rm(scratchDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  };
}
