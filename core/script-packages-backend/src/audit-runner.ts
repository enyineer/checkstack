import type {
  AuditAdvisory,
  AuditRunSummary,
  ManifestEntry,
} from "@checkstack/script-packages-common";
import { extractErrorMessage } from "@checkstack/common";
import type { InstallerLock } from "./install-state-store";
import type { AuditStore } from "./stores";
import { countBySeverity } from "./audit-parse";
import type { InstalledPackages } from "./audit-scanner";
import { sortManifest } from "./lockfile";
import type { VulnerabilityReportSummary } from "./problems";

/**
 * Build an `auditNow()` callable that wires the pure audit pieces (scanner,
 * store, problem reports) together, shared by the admin `auditNow` RPC and the
 * scheduled recurring job (so the safety logic lives in exactly one place).
 * Mirrors {@link createBlobGcTrigger}.
 *
 * Election + mutual exclusion: takes the installer-election advisory lock for
 * the whole pass, so a concurrent install / migration / blob-GC (which
 * contend for the same lock) cannot run while the audit does, and vice versa.
 * If the lock is held, the audit refuses cleanly and retries on the next tick.
 *
 * Notifications: every pass reports its findings as "Script package
 * vulnerability" problems (`reportFindings`): advisories at or above
 * `AUDIT_NOTIFY_THRESHOLD` report `bad`, previously stored ones that are gone
 * report `clear`. The problems platform de-dups, so a stable set notifies
 * nobody. All severities are RECORDED regardless.
 */

export interface AuditRunnerDeps {
  installerLock: InstallerLock;
  auditStore: Pick<
    AuditStore,
    "allAdvisories" | "replaceForHash" | "pruneHashesNotIn" | "recordRun" | "recordError"
  >;
  /** What is installed: the state hosts converge to, not the allowlist. */
  loadCurrent(): Promise<InstalledPackages & { lockfileHash: string | null }>;
  /** Run the actual `bun audit` scan against the installed packages. */
  scan(input: InstalledPackages): Promise<{ advisories: AuditAdvisory[] }>;
  /**
   * Report this pass's findings as problems: `previous` is every advisory the
   * store held before the pass, `current` this pass's. Throws when a report
   * failed (the previous findings are then kept so the next pass retries).
   */
  reportFindings(input: {
    previous: AuditAdvisory[];
    current: AuditAdvisory[];
    installedVersions: ReadonlyMap<string, string>;
  }): Promise<VulnerabilityReportSummary>;
  /** Broadcast the audit-completed signal so settings pages refresh. */
  emitCompleted(input: {
    lockfileHash: string | null;
    total: number;
  }): Promise<void>;
  logger?: { debug(msg: string): void; error(msg: string): void };
}

/** The installed version of each package; several are listed together. */
function versionsByName(manifest: ManifestEntry[]): ReadonlyMap<string, string> {
  const versions = new Map<string, string>();
  for (const { name, version } of sortManifest(manifest)) {
    const known = versions.get(name);
    versions.set(name, known ? `${known}, ${version}` : version);
  }
  return versions;
}

export function createAuditRunner(
  deps: AuditRunnerDeps,
): () => Promise<AuditRunSummary> {
  return async function auditNow(): Promise<AuditRunSummary> {
    const lock = await deps.installerLock.tryInstallerLock();
    if (!lock) {
      const reason =
        "Packages are being installed or cleaned up right now. Try again in a minute.";
      deps.logger?.debug(reason);
      return { ran: false, reason, lockfileHash: null, total: 0, notified: 0 };
    }

    try {
      const current = await deps.loadCurrent();
      const lockfileHash = current.lockfileHash;
      const installedVersions = versionsByName(current.manifest);
      // Every finding the last passes stored, of any hash: what to clear.
      const previous = await deps.auditStore.allAdvisories();

      // Nothing installed -> an empty, error-free result (and every previous
      // finding clears).
      let advisories: AuditAdvisory[] = [];
      if (lockfileHash) {
        const scanned = await deps.scan({
          manifest: current.manifest,
          bunLock: current.bunLock,
        });
        advisories = scanned.advisories;
        // Persist findings first, so the read path is correct even if a
        // report fails.
        await deps.auditStore.replaceForHash({ lockfileHash, advisories });
      }
      await deps.auditStore.recordRun({
        lockfileHash,
        total: advisories.length,
        counts: countBySeverity(advisories),
      });

      let reported = 0;
      try {
        const summary = await deps.reportFindings({
          previous,
          current: advisories,
          installedVersions,
        });
        reported = summary.reported;
        // Drop advisory rows of superseded lockfile hashes, only once every
        // clear landed (they are the record of what to clear). Only the
        // current hash is queryable. Best-effort: a prune failure must not
        // fail the run.
        await deps.auditStore
          .pruneHashesNotIn(lockfileHash ? [lockfileHash] : [])
          .catch((error) => {
            deps.logger?.error(
              `Audit: pruning superseded advisory hashes failed: ${extractErrorMessage(error)}`,
            );
          });
      } catch (error) {
        deps.logger?.error(
          `Audit: reporting vulnerability problems failed (retried next pass): ${extractErrorMessage(error)}`,
        );
      }

      await deps.emitCompleted({ lockfileHash, total: advisories.length });

      return {
        ran: true,
        lockfileHash,
        total: advisories.length,
        notified: reported,
      };
    } catch (error) {
      const message = extractErrorMessage(error);
      deps.logger?.error(`Audit pass failed: ${message}`);
      await deps.auditStore.recordError(message).catch(() => {});
      return { ran: false, reason: message, lockfileHash: null, total: 0, notified: 0 };
    } finally {
      await lock.release();
    }
  };
}
