import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createEntityKindRegistry } from "../kind-registry";
import { createProviderTypeRegistry } from "../provider-types";
import { createSyncWorker, nameSyncSchedules } from "./sync-worker";
import type { SyncLocks } from "./sync-locks";

/**
 * M10: syncs of one provider are serialized across pods through a shared
 * (Postgres advisory) lock. Here the lock is an in-memory model of that
 * mutual exclusion; `sync-locks.it.test.ts` proves the real lock holds across
 * two pools.
 */
function fakeLocks(): SyncLocks & { held: Set<string>; releases: number } {
  const held = new Set<string>();
  const state = {
    held,
    releases: 0,
    tryAcquireProvider: async ({ providerId }: { providerId: string }) => {
      if (held.has(providerId)) return null;
      held.add(providerId);
      return {
        release: async () => {
          held.delete(providerId);
          state.releases++;
        },
      };
    },
    withClaim: <T>({ fn }: { fn: () => Promise<T> }) => fn(),
  };
  return state;
}

/** A db whose provider lookup records that a sync really started. */
function recordingDb(): { db: never; lookups: number } {
  const state = { lookups: 0, db: undefined as never };
  const chain = {
    select: () => chain,
    from: () => chain,
    where: async () => {
      state.lookups++;
      return [];
    },
    // Storing the outcome of a run is not a lookup.
    update: () => ({ set: () => ({ where: async () => {} }) }),
  };
  state.db = chain as never;
  return state;
}

/** Run one job of the worker for a provider. */
function run({
  worker,
  providerId,
}: {
  worker: ReturnType<typeof createSyncWorker>;
  providerId: string;
}): Promise<unknown> {
  const data = { providerId };
  return worker.handler({
    data,
    job: { id: "job-1", data, timestamp: new Date(), dueAt: new Date() },
  });
}

function buildWorker({ locks, db }: { locks: SyncLocks; db: never }) {
  const outcomes: Array<{ providerId: string; error: string | null }> = [];
  const worker = createSyncWorker({
    db,
    logger: createMockLogger(),
    kindRegistry: createEntityKindRegistry(),
    providerTypes: createProviderTypeRegistry(),
    secretStore: { resolve: async () => "" },
    locks,
    onSyncOutcome: async (outcome) => {
      outcomes.push(outcome);
    },
  });
  return { worker, outcomes };
}

describe("GitOps sync worker: one sync per provider at a time", () => {
  it("skips a run while another sync of the same provider holds the lock", async () => {
    const locks = fakeLocks();
    const state = recordingDb();
    const { worker, outcomes } = buildWorker({ locks, db: state.db });

    // Another pod is syncing provider p1.
    const other = await locks.tryAcquireProvider({ providerId: "p1" });
    await run({ worker, providerId: "p1" });
    expect(state.lookups).toBe(0);
    expect(outcomes).toEqual([]);

    await other?.release();
    // Once it finished, the next run proceeds (the provider is unknown here,
    // so the run reports that failure) and releases the lock afterwards.
    await run({ worker, providerId: "p1" });
    expect(state.lookups).toBe(1);
    expect(outcomes).toHaveLength(1);
    expect(locks.held.size).toBe(0);
  });

  it("does not block a different provider", async () => {
    const locks = fakeLocks();
    const state = recordingDb();
    const { worker } = buildWorker({ locks, db: state.db });
    await locks.tryAcquireProvider({ providerId: "p1" });
    await run({ worker, providerId: "p2" });
    expect(state.lookups).toBe(1);
  });
});

// Regression (fin/9): two "Sync from Git" schedules could not be told apart.
describe("nameSyncSchedules", () => {
  it("names the repository, and the path when two providers read the same one", () => {
    const names = nameSyncSchedules({
      providers: [
        { id: "p1", target: "acme/platform", pathPattern: "systems/**" },
        { id: "p2", target: "acme/platform", pathPattern: "checks/**" },
        { id: "p3", target: "acme/shop", pathPattern: ".checkstack/**" },
      ],
    });
    expect([...names]).toEqual([
      ["gitops-sync-p1", "acme/platform (systems/**)"],
      ["gitops-sync-p2", "acme/platform (checks/**)"],
      ["gitops-sync-p3", "acme/shop"],
    ]);
  });
});
