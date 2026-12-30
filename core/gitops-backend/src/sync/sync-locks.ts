import type { AdvisoryLockService } from "@checkstack/backend-api";
import { entityKeyOf } from "@checkstack/gitops-common";

/**
 * The two cluster-wide locks a sync takes, both Postgres advisory locks (the
 * database is shared by every pod, so they hold across pods):
 *
 * - The PROVIDER lock serializes syncs of one provider. A recurring tick and a
 *   manual "Sync now" (or two pods picking up jobs at once) would otherwise
 *   reconcile the same repository concurrently and create duplicate objects.
 *   A sync that cannot take it is skipped: the one running covers it.
 * - The CLAIM lock serializes taking ownership of one (namespace, kind, name) across
 *   providers, so two providers that declare the same new name at the same
 *   moment cannot both create it: the second sees the first's provenance and
 *   reports a conflict.
 */
export interface SyncLocks {
  tryAcquireProvider(args: {
    providerId: string;
  }): Promise<{ release(): Promise<void> } | null>;
  withClaim<T>(args: {
    namespace: string;
    kind: string;
    entityName: string;
    fn: () => Promise<T>;
  }): Promise<T>;
}

export function providerSyncLockKey({ providerId }: { providerId: string }): string {
  return `gitops.sync:${providerId}`;
}

export function claimLockKey({
  namespace,
  kind,
  entityName,
}: {
  namespace: string;
  kind: string;
  entityName: string;
}): string {
  return `gitops.claim:${entityKeyOf({ namespace, kind, name: entityName })}`;
}

export function createSyncLocks({
  advisoryLock,
}: {
  advisoryLock: Pick<AdvisoryLockService, "tryAcquire" | "withXactLock">;
}): SyncLocks {
  return {
    tryAcquireProvider: ({ providerId }) =>
      advisoryLock.tryAcquire(providerSyncLockKey({ providerId })),
    withClaim: ({ namespace, kind, entityName, fn }) =>
      advisoryLock.withXactLock({
        key: claimLockKey({ namespace, kind, entityName }),
        fn,
      }),
  };
}
