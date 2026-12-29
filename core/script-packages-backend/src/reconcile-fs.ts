import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MaterializeInput, ReconcileDeps } from "./reconciler";
import { unpackInto } from "./cache-archive";
import { BlobIntegrityError, verifyBlobSha256 } from "./blob-hash";
import { atomicSymlinkSwap, readCurrentTarget } from "./atomic-symlink";
import { storePaths } from "./data-dir";
import { sweepTreeGc } from "./tree-gc";
import { runBun, writeBunProject } from "./bun-command";
import { manifestPackageJson, needsBunLock } from "./lockfile";
import { lockedPackageJson } from "./parse-bun-lock";
import { extractErrorMessage } from "@checkstack/common";

/**
 * Concrete filesystem/Bun adapter for the host {@link ReconcileDeps}.
 *
 * Layout under the store root:
 *   - `cache/`                 Bun cache (blobs extracted here)
 *   - `cache/.cs-integrity/`   marker files (hex integrity) tracking which
 *                              blobs are seeded - the cache dir names are
 *                              `name@version@@@n`, not integrities, so we
 *                              track presence out-of-band for delta diffing
 *   - `trees/<lockfileHash>/`  a materialized install (package.json, bun.lock
 *                              and the `bun install --offline` node_modules)
 *   - `.tree-build/`           a tree while it is being installed; it moves to
 *                              `trees/` only once it is complete
 *   - `current -> trees/<hash>`atomically-flipped symlink the runner's
 *                              `resolutionRoot` points at
 *
 * Materialize seeds nothing itself - the reconciler has already extracted
 * the needed blobs into `cache/`. It writes the installer's `bun.lock` with
 * its package.json, runs `bun install --offline --frozen-lockfile` (zero
 * network, puts every version where the installer had it), then atomically
 * flips `current`.
 */

const INTEGRITY_MARKER_DIR = ".cs-integrity";

/** Written last into a tree: without it, the tree is built again. */
const TREE_COMPLETE_MARKER = ".checkstack-complete";
const TREE_BUILD_DIR = ".tree-build";

function integrityMarkerName(integrity: string): string {
  return Buffer.from(integrity, "utf8").toString("hex");
}

export function createReconcileFsDeps(input: {
  storeRoot: string;
  /** Fetch a blob (shared store on core; HTTP on satellite). */
  fetchBlob: (input: { integrity: string }) => Promise<Uint8Array>;
  /**
   * Tree-GC grace window (ms). Defaults inside {@link sweepTreeGc} to a value
   * comfortably exceeding the max run timeout so a live run pinned to an
   * old tree is never deleted. Injectable for tests.
   */
  treeGcGraceMs?: number;
  logger?: { debug(msg: string): void; error(msg: string): void };
}): ReconcileDeps {
  const paths = storePaths(input.storeRoot);
  const markerDir = path.join(paths.cache, INTEGRITY_MARKER_DIR);

  async function buildTree({
    dir,
    lockfileHash,
    manifest,
    bunLock,
  }: MaterializeInput & { dir: string }): Promise<void> {
    if (!bunLock && needsBunLock(lockfileHash)) {
      throw new Error(
        `The lockfile of ${lockfileHash} is missing, so its packages cannot be installed yet.`,
      );
    }
    await mkdir(paths.cache, { recursive: true });
    await writeBunProject({
      dir,
      packageJson: bunLock
        ? lockedPackageJson(bunLock)
        : manifestPackageJson(manifest),
      bunLock,
    });
    const { stderr, exitCode } = await runBun({
      args: [
        "install",
        "--offline",
        "--ignore-scripts",
        bunLock ? "--frozen-lockfile" : "--no-save",
      ],
      cwd: dir,
      cacheDir: paths.cache,
    });
    if (exitCode !== 0) {
      throw new Error(
        `bun install --offline failed for ${lockfileHash} (exit ${exitCode}): ${stderr.slice(0, 800)}`,
      );
    }
    await writeFile(path.join(dir, TREE_COMPLETE_MARKER), "");
  }

  return {
    logger: input.logger,

    async localCacheIntegrities() {
      try {
        const hexes = await readdir(markerDir);
        return hexes.map((hex) =>
          Buffer.from(hex, "hex").toString("utf8"),
        );
      } catch {
        return [];
      }
    },

    fetchBlob: input.fetchBlob,

    async seedBlob({ entry, bytes }) {
      // Verify the transported bytes against the manifest's recorded blob
      // hash BEFORE extracting. On a mismatch, discard + error clearly so a
      // corrupt/tampered blob is never materialized. (Entries published
      // before `blobSha256` skip verification — backward-safe.)
      const verdict = verifyBlobSha256({ entry, bytes });
      if (!verdict.ok) {
        throw new BlobIntegrityError({
          entry,
          expected: verdict.expected,
          actual: verdict.actual,
        });
      }
      await mkdir(paths.cache, { recursive: true });
      await unpackInto({ targetDir: paths.cache, bytes });
      await mkdir(markerDir, { recursive: true });
      await writeFile(
        path.join(markerDir, integrityMarkerName(entry.integrity)),
        entry.integrity,
      );
    },

    async currentLockfileHash() {
      const target = await readCurrentTarget(paths.current);
      if (!target) return;
      // target is `trees/<hash>`; the hash is the basename.
      const hash = path.basename(target);
      return (await isCompleteTree(path.join(paths.trees, hash)))
        ? hash
        : undefined;
    },

    async materializeAndFlip({ lockfileHash, manifest, bunLock }) {
      const treeDir = path.join(paths.trees, lockfileHash);
      if (!(await isCompleteTree(treeDir))) {
        const buildRoot = path.join(input.storeRoot, TREE_BUILD_DIR);
        const buildDir = path.join(buildRoot, "new");
        // Also removes what an interrupted build left behind.
        await rm(buildRoot, { recursive: true, force: true });
        try {
          await buildTree({ dir: buildDir, lockfileHash, manifest, bunLock });
          await mkdir(paths.trees, { recursive: true });
          if (await exists(treeDir)) {
            await rename(treeDir, path.join(buildRoot, "incomplete"));
          }
          await rename(buildDir, treeDir);
        } finally {
          await rm(buildRoot, { recursive: true, force: true }).catch(() => {});
        }
      }
      await atomicSymlinkSwap({
        linkPath: paths.current,
        target: path.join("trees", lockfileHash),
      });

      // Host-local tree GC after a successful flip: prune old non-current
      // trees past the grace window. Best-effort — a sweep failure must never
      // fail a reconcile (the new tree is already live). The grace window
      // guards live runs still pinned to a just-superseded tree.
      try {
        await sweepTreeGc({
          storeRoot: input.storeRoot,
          graceMs: input.treeGcGraceMs,
          logger: input.logger,
        });
      } catch (error) {
        input.logger?.error(
          `Tree GC after flip to ${lockfileHash} failed: ${extractErrorMessage(error)}`,
        );
      }
    },
  };
}

async function isCompleteTree(treeDir: string): Promise<boolean> {
  return exists(path.join(treeDir, TREE_COMPLETE_MARKER));
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}
