import { extractErrorMessage } from "@checkstack/common";
import { BlobIntegrityError, BlobUnavailableError } from "./blob-hash";

const isStaleArchive = (error: unknown): boolean =>
  error instanceof BlobIntegrityError || error instanceof BlobUnavailableError;

/**
 * Reconcile with one bounded self-heal for a stale manifest.
 *
 * A {@link BlobIntegrityError} means the manifest's recorded `blobSha256`
 * disagrees with the blob the store holds (e.g. a manifest stamped by an
 * older installer that hashed a rebuilt archive instead of the stored one).
 * A {@link BlobUnavailableError} means the storage no longer holds the archive
 * at all (removed by clean-up, or left behind in a replaced store). The
 * mismatched blob is NEVER accepted. Instead `reinstall` re-resolves from the
 * registry, re-publishes what is missing and re-stamps the manifest from the
 * stored blobs, and the reconcile is retried once against the fresh state. Any
 * other error, or a second failure, propagates to the caller.
 *
 * When another pod holds the installer lock it is repairing the same archives,
 * so this pod retries until they are there instead of staying without packages.
 */
export async function reconcileWithSelfHeal({
  reconcile,
  reinstall,
  logger,
  waitMs = 120_000,
  pollMs = 1000,
}: {
  /** Reconcile against the CURRENT durable state (reloads it each call). */
  reconcile(): Promise<void>;
  reinstall(): Promise<{ started: boolean; reason?: string }>;
  logger?: { warn(msg: string): void };
  /** How long to wait for a pod that is already repairing. */
  waitMs?: number;
  pollMs?: number;
}): Promise<void> {
  try {
    await reconcile();
  } catch (error) {
    if (!isStaleArchive(error)) throw error;
    logger?.warn(
      `Script-package manifest is stale (${extractErrorMessage(error)}); ` +
        `re-installing to refresh it.`,
    );
    const outcome = await reinstall();
    if (!outcome.started) {
      const deadline = Date.now() + waitMs;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, pollMs));
        try {
          await reconcile();
          return;
        } catch (retryError) {
          if (!isStaleArchive(retryError)) throw retryError;
        }
      }
      throw new Error(
        `Self-heal re-install did not run: ${outcome.reason ?? "unknown reason"}`,
        { cause: error },
      );
    }
    await reconcile();
  }
}

/**
 * Startup backstop: bring this pod to the durable desired state.
 *
 * - `ready`: reconcile (with the stale-manifest self-heal).
 * - `error` / `installing`: a previous install failed or its pod died, and
 *   nothing else will ever retry it, so retry once per boot. The installer
 *   advisory lock inside `reinstall` is the stampede guard: with N pods only
 *   one installs, the rest get `started: false` and carry on. After a
 *   successful install the fresh state is reconciled.
 * - otherwise nothing to do.
 */
export async function convergeOnStartup({
  loadStatus,
  reconcile,
  reinstall,
  logger,
}: {
  loadStatus(): Promise<{ status: string; hasLockfile: boolean }>;
  reconcile(): Promise<void>;
  reinstall(): Promise<{ started: boolean; reason?: string }>;
  logger?: { warn(msg: string): void; debug?(msg: string): void };
}): Promise<void> {
  const { status, hasLockfile } = await loadStatus();
  if (status === "error" || status === "installing") {
    logger?.warn(
      `Script-package install state is "${status}" at startup; retrying the install once.`,
    );
    const outcome = await reinstall();
    if (!outcome.started) {
      logger?.debug?.(
        `Startup install retry skipped: ${outcome.reason ?? "unknown reason"}`,
      );
      return;
    }
    await reconcileWithSelfHeal({ reconcile, reinstall, logger });
    return;
  }
  if (status === "ready" && hasLockfile) {
    await reconcileWithSelfHeal({ reconcile, reinstall, logger });
  }
}
