import type { AdvisoryLockService } from "@checkstack/backend-api";

/**
 * The two cluster-wide locks a sync takes, both Postgres advisory locks (the
 * database is shared by every pod, so they hold across pods):
 *
 * - The PROVIDER lock serializes syncs of one provider. A recurring tick and a
 *   manual "Sync now" (or two pods picking up jobs at once) would otherwise
 *   reconcile the same repository concurrently and create duplicate objects.
 *   A sync that cannot take it is skipped: the one running covers it.
 * - The CLAIM lock serializes taking ownership of one (kind, name) across
 *   providers, so two providers that declare the same new name at the same
 *   moment cannot both create it: the second sees the first's provenance and
 *   reports a conflict.
 */
export interface SyncLocks {
  tryAcquireProvider(args: {
    providerId: string;
  }): Promise<{ release(): Promise<void> } | null>;
  withClaim<T>(args: {
    kind: string;
    entityName: string;
    fn: () => Promise<T>;
  }): Promise<T>;
}

export function providerSyncLockKey({ providerId }: { providerId: string }): string {
  return `gitops.sync:${providerId}`;
}

export function claimLockKey({
  kind,
  entityName,
}: {
  kind: string;
  entityName: string;
}): string {
  return `gitops.claim:${kind}:${entityName}`;
}

export function createSyncLocks({
  advisoryLock,
}: {
  advisoryLock: Pick<AdvisoryLockService, "tryAcquire" | "withXactLock">;
}): SyncLocks {
  return {
    tryAcquireProvider: ({ providerId }) =>
      advisoryLock.tryAcquire(providerSyncLockKey({ providerId })),
    withClaim: ({ kind, entityName, fn }) =>
      advisoryLock.withXactLock({ key: claimLockKey({ kind, entityName }), fn }),
  };
}
