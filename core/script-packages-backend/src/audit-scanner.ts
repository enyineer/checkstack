import { rm } from "node:fs/promises";
import type {
  AuditAdvisory,
  ManifestEntry,
} from "@checkstack/script-packages-common";
import { extractErrorMessage } from "@checkstack/common";
import { runBun, writeBunProject, type SpawnFn } from "./bun-command";
import { manifestPackageJson } from "./lockfile";
import { lockedPackageJson } from "./parse-bun-lock";
import { renderNpmrc, type NpmrcInput } from "./npmrc";
import { parseBunAudit } from "./audit-parse";

/**
 * Runs `bun audit --json` against the INSTALLED script packages: it reads the
 * lockfile hosts install from, never the allowlist, which may have changed
 * since. The registry config is the installer's. `bun audit` compares the
 * lockfile with the advisory database; it neither installs nor runs a package.
 *
 * The token-bearing scratch dir is removed on EVERY exit path (success OR
 * throw) so the plaintext registry token never lingers on disk.
 */

export interface AuditScannerOptions {
  /** Scratch dir for the audit (created + removed per scan). */
  scratchDir: string;
  /** The installer's Bun cache dir, so nothing is downloaded a second time. */
  cacheDir: string;
  /** Registry config (token already resolved from the secret store). */
  registry: NpmrcInput;
  /** Injectable spawn (defaults to Bun's `spawn`); for tests. */
  spawnFn?: SpawnFn;
}

export interface AuditScanResult {
  advisories: AuditAdvisory[];
}

/** The installed packages an audit pass looks at. */
export interface InstalledPackages {
  manifest: ManifestEntry[];
  bunLock: string | null;
}

export interface AuditScanner {
  scan(input: InstalledPackages): Promise<AuditScanResult>;
}

export function createAuditScanner({
  scratchDir,
  cacheDir,
  registry,
  spawnFn,
}: AuditScannerOptions): AuditScanner {
  return {
    async scan({ manifest, bunLock }) {
      if (manifest.length === 0) return { advisories: [] };

      const run = (args: string[]) =>
        runBun({ args, cwd: scratchDir, cacheDir, spawnFn });
      await rm(scratchDir, { recursive: true, force: true });
      try {
        await writeBunProject({
          dir: scratchDir,
          packageJson: bunLock
            ? lockedPackageJson(bunLock)
            : manifestPackageJson(manifest),
          bunLock,
          npmrc: renderNpmrc(registry),
        });
        if (!bunLock) {
          const lock = await run([
            "install",
            "--lockfile-only",
            "--ignore-scripts",
          ]);
          if (lock.exitCode !== 0) {
            throw new Error(
              `bun install (for audit) failed (exit ${lock.exitCode}): ${lock.stderr.slice(0, 800)}`,
            );
          }
        }

        // The exit code says nothing (non-zero with findings, and in some Bun
        // versions without), so only the output decides.
        const { stdout, stderr } = await run(["audit", "--json"]);
        try {
          return parseBunAudit(stdout);
        } catch (error) {
          // Only Bun's own stderr, never the .npmrc / token.
          throw new Error(
            `The security check did not complete: ${extractErrorMessage(error)}${
              stderr ? ` ${stderr.trim().slice(0, 400)}` : ""
            }`,
            { cause: error },
          );
        }
      } finally {
        await rm(scratchDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  };
}
