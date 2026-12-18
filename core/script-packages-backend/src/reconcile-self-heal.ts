import { extractErrorMessage } from "@checkstack/common";
import { BlobIntegrityError, BlobUnavailableError } from "./blob-hash";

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
 */
export async function reconcileWithSelfHeal({
  reconcile,
  reinstall,
  logger,
}: {
  /** Reconcile against the CURRENT durable state (reloads it each call). */
  reconcile(): Promise<void>;
  reinstall(): Promise<{ started: boolean; reason?: string }>;
  logger?: { warn(msg: string): void };
}): Promise<void> {
  try {
    await reconcile();
  } catch (error) {
    if (
      !(error instanceof BlobIntegrityError) &&
      !(error instanceof BlobUnavailableError)
    ) {
      throw error;
    }
    logger?.warn(
      `Script-package manifest is stale (${extractErrorMessage(error)}); ` +
        `re-installing to refresh it.`,
    );
    const outcome = await reinstall();
    if (!outcome.started) {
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
