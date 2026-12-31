import { noLongerExistsText } from "@checkstack/common";
import { decrypt } from "@checkstack/backend-api/host";
import type { SafeDatabase, WorkerDefinition } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { SYNC_QUEUE, syncWorker } from "../jobs";

import type { QueueManager } from "@checkstack/queue-api";
import type { InternalEntityKindRegistry } from "../kind-registry";
import type { SecretStore } from "../secret-resolver";
import * as schema from "../schema";
import { reconcileProvider, updateProviderSyncStatus } from "./reconciler";
import type { GitOpsProviderTypeRegistry } from "../provider-types";
import { migrateStoredConfig, resolveProviderConfig } from "../provider-config";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { GitopsSyncOutcomeReporter } from "../problems";
import type { SyncLocks } from "./sync-locks";

type Db = SafeDatabase<typeof schema>;

/** The recurring per-provider sync payload (the provider row is re-read). */
export const SyncJobPayloadSchema = z.object({ providerId: z.string() });
export type SyncJobPayload = z.infer<typeof SyncJobPayloadSchema>;

interface SyncWorkerDeps {
  db: Db;
  logger: Logger;
  kindRegistry: InternalEntityKindRegistry;
  /** Registered repository provider types; a provider's type picks its scraper. */
  providerTypes: GitOpsProviderTypeRegistry;
  secretStore: SecretStore;
  /**
   * The outcome of every sync run (the "GitOps sync failing" problem).
   * Best-effort: a failed report is logged, never fails the sync.
   */
  onSyncOutcome?: GitopsSyncOutcomeReporter;
  /** Cluster-wide sync locks (Postgres advisory locks, see `sync-locks.ts`). */
  locks: SyncLocks;
  /**
   * Called after a sync run that finished without error, so a provider's own
   * post-sync work can run (for example the Backstage team sync). Best-effort:
   * a failure is logged, never fails the sync.
   */
  onProviderSynced?: (providerId: string) => Promise<void>;
}

/**
 * The GitOps sync worker, for `env.registerWorker`. A failed sync is logged and
 * the provider's next scheduled tick is the retry.
 */
export function createSyncWorker(
  deps: SyncWorkerDeps,
): WorkerDefinition<SyncJobPayload> {
  const { db, logger, kindRegistry, providerTypes, secretStore, onSyncOutcome, locks } = deps;
  const notifySynced = async (providerId: string) => {
    if (!deps.onProviderSynced) return;
    try {
      await deps.onProviderSynced(providerId);
    } catch (error) {
      logger.warn(
        `GitOps sync: post-sync work for provider ${providerId} failed: ${String(error)}`,
      );
    }
  };
  const reportOutcome = async (outcome: { providerId: string; error: string | null }) => {
    if (!onSyncOutcome) return;
    try {
      await onSyncOutcome(outcome);
    } catch (error) {
      logger.warn(
        `GitOps sync: reporting the sync outcome of provider ${outcome.providerId} failed: ${String(error)}`,
      );
    }
  };
  return {
    ...syncWorker,
    payload: SyncJobPayloadSchema,
    nameSchedules: async () =>
      nameSyncSchedules({
        providers: await db
          .select({
            id: schema.providers.id,
            target: schema.providers.target,
            pathPattern: schema.providers.pathPattern,
          })
          .from(schema.providers),
      }),
    handler: async ({ data: { providerId } }) => {
      // One sync per provider at a time, across every pod: a recurring tick and
      // a "Sync now" job (or two pods) must never reconcile one repository
      // concurrently. The sync already running covers this request.
      const providerLock = await locks.tryAcquireProvider({ providerId });
      if (!providerLock) {
        logger.info(
          `GitOps sync: provider ${providerId} is already syncing; skipping this run`,
        );
        return;
      }
      logger.info(`GitOps sync: starting sync for provider ${providerId}`);

      try {
        const result = await runSyncForProvider({
          providerId,
          db,
          logger,
          kindRegistry,
          providerTypes,
          secretStore,
          withClaim: locks.withClaim,
        });

        logger.info(
          `GitOps sync: completed for provider ${providerId} — ` +
            `created=${result.created} updated=${result.updated} unchanged=${result.unchanged} ` +
            `orphaned=${result.orphaned} deleted=${result.deleted} errors=${result.errors}`,
        );
        // "GitOps sync failing" means that the source, or a part of it, could
        // not be read (the transport), exactly like a collector. A manifest that
        // is invalid never opens this problem (`result.errors`): it shows on its
        // object and as the provider's last sync error.
        await reportOutcome({ providerId, error: result.unreadError ?? null });
        await notifySynced(providerId);
      } catch (error) {
        logger.error(
          `GitOps sync: failed for provider ${providerId}: ${error}`,
        );
        try {
          await updateProviderSyncStatus({ db, providerId, error: String(error) });
        } catch (statusError) {
          logger.warn(
            `GitOps sync: storing the sync error of provider ${providerId} failed: ${String(statusError)}`,
          );
        }
        await reportOutcome({ providerId, error: String(error) });
      } finally {
        await providerLock.release();
      }
    },
  };
}

/** The id of a provider's recurring sync. */
const syncScheduleId = ({ providerId }: { providerId: string }): string =>
  `gitops-sync-${providerId}`;

/**
 * What every recurring sync reads: the repository, and the path in it when
 * several providers read the same one.
 */
export function nameSyncSchedules({
  providers,
}: {
  providers: ReadonlyArray<{ id: string; target: string; pathPattern: string }>;
}): ReadonlyMap<string, string> {
  const times = new Map<string, number>();
  for (const { target } of providers) times.set(target, (times.get(target) ?? 0) + 1);
  return new Map(
    providers.map(({ id, target, pathPattern }) => [
      syncScheduleId({ providerId: id }),
      times.get(target) === 1 ? target : `${target} (${pathPattern})`,
    ]),
  );
}

/** Schedule the recurring sync job of every existing provider (idempotent). */
export async function scheduleExistingProviders(deps: {
  db: Db;
  logger: Logger;
  queueManager: QueueManager;
}): Promise<void> {
  const { db, logger, queueManager } = deps;
  const providers = await db.select().from(schema.providers);

  for (const provider of providers) {
    await scheduleSyncForProvider({
      queueManager,
      providerId: provider.id,
      syncIntervalSeconds: provider.syncInterval,
    });
  }

  logger.info(
    `GitOps sync worker initialized. ${providers.length} provider(s) scheduled.`,
  );
}

/**
 * Loads a provider from DB and runs the reconciliation cycle.
 */
async function runSyncForProvider(params: {
  providerId: string;
  db: Db;
  logger: Logger;
  kindRegistry: InternalEntityKindRegistry;
  providerTypes: GitOpsProviderTypeRegistry;
  secretStore: SecretStore;
  withClaim: SyncLocks["withClaim"];
}) {
  const { providerId, db, logger, kindRegistry, providerTypes, secretStore, withClaim } = params;

  const rows = await db
    .select()
    .from(schema.providers)
    .where(eq(schema.providers.id, providerId));

  const provider = rows[0];
  if (!provider) {
    throw new Error(noLongerExistsText({ thing: "GitOps provider" }), {
      cause: { providerId },
    });
  }

  const providerType = providerTypes.get(provider.type);
  if (!providerType) {
    throw new Error(
      `This GitOps provider has type "${provider.type}", which no installed plugin provides. Available: ${providerTypes
        .list()
        .map((entry) => entry.id)
        .join(", ")}.`,
    );
  }
  const scraper = providerType.scraper;

  // The type-specific config (plan v2, decision 3), with its secret fields
  // decrypted for this run only.
  const config = resolveProviderConfig({
    type: providerType,
    config: await migrateStoredConfig({
      type: providerType,
      config: provider.config,
      version: provider.configVersion,
    }),
  });

  // Decrypt authToken from database (stored encrypted via DynamicForm secret field)
  let authToken: string | undefined;
  if (provider.authToken) {
    try {
      authToken = decrypt(provider.authToken);
    } catch (error) {
      logger.error(
        `GitOps sync: failed to decrypt authToken for provider ${providerId}: ${error}`,
      );
      throw new Error("Failed to decrypt the auth token of this GitOps provider", {
        cause: { providerId },
      });
    }
  }

  return reconcileProvider({
    providerId: provider.id,
    providerType: provider.type,
    target: provider.target,
    pathPattern: provider.pathPattern,
    authToken,
    baseUrl: provider.baseUrl ?? undefined,
    config,
    deletionPolicy: provider.deletionPolicy,
    db,
    logger,
    kindRegistry,
    secretStore,
    scraper,
    withClaim,
  });
}

/**
 * Schedules (or updates) a recurring sync job for a provider.
 * Called during bootstrap and when providers are created/updated.
 */
export async function scheduleSyncForProvider(params: {
  queueManager: QueueManager;
  providerId: string;
  syncIntervalSeconds: number;
}): Promise<void> {
  const { queueManager, providerId, syncIntervalSeconds } = params;
  const queue = queueManager.getQueue<SyncJobPayload>(SYNC_QUEUE);

  await queue.scheduleRecurring(
    { data: { providerId }, options: {
      jobId: syncScheduleId({ providerId }),
      intervalSeconds: syncIntervalSeconds,
    } },
  );
}

/**
 * Enqueues a one-off sync job for a provider (used by triggerSync RPC).
 */
export async function triggerSyncForProvider(params: {
  queueManager: QueueManager;
  providerId: string;
}): Promise<void> {
  const { queueManager, providerId } = params;
  const queue = queueManager.getQueue<SyncJobPayload>(SYNC_QUEUE);

  await queue.enqueue({ data: { providerId } });
}

/**
 * Cancels the recurring sync job for a provider (used when deleting a provider).
 */
export async function cancelSyncForProvider(params: {
  queueManager: QueueManager;
  providerId: string;
}): Promise<void> {
  const { queueManager, providerId } = params;
  const queue = queueManager.getQueue<SyncJobPayload>(SYNC_QUEUE);

  await queue.cancelRecurring({ jobId: syncScheduleId({ providerId }) });
}
