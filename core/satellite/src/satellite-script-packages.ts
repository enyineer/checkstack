import {
  computeLockfileHash,
  needsBunLock,
  reconcileToHash,
  createReconcileFsDeps,
  packageSync,
} from "@checkstack/script-packages-backend";
import { extractErrorMessage } from "@checkstack/common";

/** How long to wait before a failed install is tried again. */
const RETRY_MS = 30_000;

export interface ManifestReply {
  entries: {
    name: string;
    version: string;
    integrity: string;
    /** Hash of the sent archive; an older core does not send it. */
    blobSha256?: string;
  }[];
  /** The lockfile to install from; an older core does not send it. */
  bunLock?: string;
}

export interface SatelliteScriptPackagesDeps {
  /** Package-store root on this satellite (`<dataDir>/script-packages`). */
  storeRoot: string;
  /** Fetch the manifest for a hash from core (over WS). */
  requestManifest(lockfileHash: string): Promise<ManifestReply>;
  /** Fetch one blob (base64) from core (over WS); null if core lacks it. */
  requestBlob(integrity: string): Promise<string | null>;
  /** Report reconcile state back to core for the admin UI. */
  reportState(state: {
    lockfileHash: string | null;
    status: "pending" | "syncing" | "ready" | "error";
    errorMessage?: string;
  }): void;
  logger?: {
    info: (msg: string) => void;
    error: (msg: string) => void;
    debug: (msg: string) => void;
  };
  /** Wait before a failed install is tried again. Injectable for tests. */
  retryMs?: number;
}

/**
 * Drives script-package reconciliation on a satellite, reusing the Phase 2
 * reconciler (`reconcileToHash` + `createReconcileFsDeps`) over the WS
 * transport: blobs are pulled from CORE, never the registry.
 *
 * Serialized: only one reconcile runs at a time; a request arriving during a
 * reconcile is coalesced to the latest desired hash. Tracks readiness so the
 * runner path can degrade clearly when packages aren't synced.
 */
export class SatelliteScriptPackages {
  private readonly deps: SatelliteScriptPackagesDeps;
  private running = false;
  private pendingHash: string | null | undefined;
  // `undefined` = never reconciled yet (distinct from a desired `null` =
  // "no packages"), so the first reconcile to null still runs + reports.
  private readyHash: string | null | undefined;
  private lastError: string | undefined;
  private requestedHash: string | null | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(deps: SatelliteScriptPackagesDeps) {
    this.deps = deps;
  }

  /** The lockfile hash this satellite has successfully materialized, if any. */
  get currentReadyHash(): string | null {
    return this.readyHash ?? null;
  }

  /** The hash core asked for last; `undefined` before the first message. */
  get configuredHash(): string | null | undefined {
    return this.requestedHash;
  }

  /**
   * Request convergence to `lockfileHash` (null = no packages). Coalesces
   * concurrent requests to the latest desired hash.
   */
  async reconcile(lockfileHash: string | null): Promise<void> {
    clearTimeout(this.retryTimer);
    this.requestedHash = lockfileHash;
    this.pendingHash = lockfileHash;
    if (this.running) return;
    this.running = true;
    try {
      // Drain coalesced requests: keep going until pending matches what we
      // last reconciled.
      for (;;) {
        const target = this.pendingHash;
        if (target === undefined || target === this.readyHash) break;
        this.pendingHash = undefined;
        await packageSync.track({ work: this.reconcileOnce(target) });
      }
    } finally {
      this.running = false;
    }
  }

  private async reconcileOnce(lockfileHash: string | null): Promise<void> {
    if (lockfileHash === null) {
      // No packages desired - mark ready with no tree.
      this.readyHash = null;
      this.lastError = undefined;
      this.deps.reportState({ lockfileHash: null, status: "ready" });
      return;
    }

    this.deps.reportState({ lockfileHash, status: "syncing" });
    try {
      const { entries, bunLock } =
        await this.deps.requestManifest(lockfileHash);
      // Install only the list that was asked for: an empty or different one
      // (core has moved on to another install) must not fill this hash.
      const received = computeLockfileHash(
        entries,
        needsBunLock(lockfileHash) ? (bunLock ?? null) : null,
      );
      if (received !== lockfileHash) {
        throw new Error(`Core has no package list for ${lockfileHash}.`);
      }
      const reconcileDeps = createReconcileFsDeps({
        storeRoot: this.deps.storeRoot,
        logger: this.deps.logger
          ? {
              debug: this.deps.logger.debug,
              error: this.deps.logger.error,
            }
          : undefined,
        fetchBlob: async ({ integrity }) => {
          const base64 = await this.deps.requestBlob(integrity);
          if (base64 === null) {
            throw new Error(
              `Core did not return blob ${integrity}; cannot reconcile.`,
            );
          }
          return new Uint8Array(Buffer.from(base64, "base64"));
        },
      });

      await reconcileToHash({
        lockfileHash,
        manifest: entries,
        bunLock: bunLock ?? null,
        deps: reconcileDeps,
      });
      this.readyHash = lockfileHash;
      this.lastError = undefined;
      this.deps.reportState({ lockfileHash, status: "ready" });
      this.deps.logger?.info(`Script packages reconciled to ${lockfileHash}.`);
    } catch (error) {
      this.lastError = extractErrorMessage(error);
      this.deps.reportState({
        lockfileHash,
        status: "error",
        errorMessage: this.lastError,
      });
      this.deps.logger?.error(
        `Script-package reconcile to ${lockfileHash} failed: ${this.lastError}`,
      );
      // Core only asks again when something changes, so try again by itself.
      this.retryTimer = setTimeout(() => {
        if (this.requestedHash === lockfileHash) {
          void this.reconcile(lockfileHash);
        }
      }, this.deps.retryMs ?? RETRY_MS);
      this.retryTimer.unref();
    }
  }
}
