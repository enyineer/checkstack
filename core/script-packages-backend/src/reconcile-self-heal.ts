import { extractErrorMessage } from "@checkstack/common";
import { BlobIntegrityError, BlobUnavailableError } from "./blob-hash";
import type { InstallOutcome } from "./install-controller";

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
 * When the re-install itself failed there is nothing to wait for.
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
  /** Resolve the INSTALLED packages again (never the edited allowlist). */
  reinstall(): Promise<InstallOutcome>;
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
      const deadline = outcome.busy ? Date.now() + waitMs : 0;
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
 * - A stored lockfile hash is what is installed, also while a newer install
 *   runs or after one failed, so the pod always reconciles to it.
 * - `error` / `installing`: a previous install failed or its pod died, and
 *   nothing else will ever retry it, so `retryInstall` runs what the admin
 *   asked for once per boot. The installer advisory lock inside it is the
 *   stampede guard: with N pods only one installs, the rest get
 *   `started: false` and carry on. After a successful install the fresh state
 *   is reconciled.
 * - `incompleteLockfile`: the stored state does not say which version belongs
 *   where, so `repair` resolves the installed packages again, once per boot
 *   until it works.
 */
export async function convergeOnStartup({
  loadStatus,
  reconcile,
  repair,
  retryInstall,
  logger,
}: {
  loadStatus(): Promise<{
    status: string;
    hasLockfile: boolean;
    incompleteLockfile?: boolean;
  }>;
  reconcile(): Promise<void>;
  /** Install the packages that are installed again. */
  repair(): Promise<InstallOutcome>;
  /** Install the current allowlist, as the unfinished install wanted to. */
  retryInstall(): Promise<InstallOutcome>;
  logger?: { warn(msg: string): void };
}): Promise<void> {
  const { status, hasLockfile, incompleteLockfile } = await loadStatus();
  const unfinished = status === "error" || status === "installing";

  let failure: unknown;
  if (hasLockfile) {
    try {
      await reconcileWithSelfHeal({ reconcile, reinstall: repair, logger });
    } catch (error) {
      // A new install below may bring what is missing.
      failure = error;
    }
  }
  if (unfinished || incompleteLockfile) {
    logger?.warn(
      unfinished
        ? `Script-package install state is "${status}" at startup; retrying the install once.`
        : "The installed script packages are resolved again, because an earlier version did not store which version of a package belongs where.",
    );
    const outcome = await (unfinished ? retryInstall() : repair());
    if (outcome.started) {
      await reconcileWithSelfHeal({ reconcile, reinstall: repair, logger });
      return;
    }
    logger?.warn(
      `The script packages were not installed again: ${outcome.reason ?? "unknown reason"}`,
    );
  }
  if (failure !== undefined) throw failure;
}
