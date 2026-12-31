import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/common";
import {
  DIGEST_CLAIM_LEASE_MS,
  digestRetryDelayMs,
  flushDueDigests,
  routeDigestDelivery,
} from "./digest-flush";
import type { DigestDeliveryOutcome } from "./external-delivery";
import { createMemoryDigestStore } from "./test-doubles";
import { teamChannelRecipient } from "./team-channels";

const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as unknown as Logger;

const T0 = new Date("2026-03-01T08:00:00Z");

async function hold({
  store,
  userId = "u1",
  strategy = "notification-slack.slack",
  count = 1,
  releaseAt = T0,
}: {
  store: ReturnType<typeof createMemoryDigestStore>;
  userId?: string;
  strategy?: string;
  count?: number;
  releaseAt?: Date;
}) {
  for (let i = 0; i < count; i++) {
    await store.insert({
      item: {
        userId,
        strategyQualifiedId: strategy,
        notificationId: null,
        payload: { title: `n${i}` },
        importance: "info",
        heldBy: "quiet-hours",
        releaseAt,
      },
    });
  }
}

describe("flushDueDigests", () => {
  it("does not send what should have gone out days ago, but does after a short downtime", async () => {
    const store = createMemoryDigestStore();
    await hold({ store, releaseAt: new Date(T0.getTime() - 3 * 86_400_000) });
    await hold({ store, releaseAt: new Date(T0.getTime() - 3 * 3_600_000) });
    const delivered: number[] = [];
    const flush = () =>
      flushDueDigests({
        store,
        logger,
        now: () => T0,
        claimToken: crypto.randomUUID(),
        deliver: async ({ items }) => {
          delivered.push(items.length);
          return { outcome: "delivered" };
        },
      });
    await flush();
    await flush();
    expect(delivered).toEqual([1]);
  });

  it("delivers ONE digest per (user, channel) and marks the items delivered", async () => {
    const store = createMemoryDigestStore();
    await hold({ store, count: 3 });
    await hold({ store, userId: "u2" });
    const delivered: Array<{ userId: string; n: number }> = [];
    const result = await flushDueDigests({
      store,
      logger,
      now: () => T0,
      claimToken: "tick-1",
      deliver: async ({ userId, items }) => {
        delivered.push({ userId, n: items.length });
        return { outcome: "delivered" };
      },
    });
    expect(delivered.toSorted((a, b) => a.userId.localeCompare(b.userId))).toEqual([
      { userId: "u1", n: 3 },
      { userId: "u2", n: 1 },
    ]);
    expect(result.digestsDelivered).toBe(2);
    expect(store.rows.every((r) => r.deliveredAt !== null)).toBe(true);
  });

  it("does not deliver items that are not due yet", async () => {
    const store = createMemoryDigestStore();
    await hold({ store, releaseAt: new Date(T0.getTime() + 60_000) });
    const result = await flushDueDigests({
      store,
      logger,
      now: () => T0,
      claimToken: "t",
      deliver: async () => ({ outcome: "delivered" }),
    });
    expect(result.claimed).toBe(0);
  });

  it("simulated pods: concurrent ticks deliver every item exactly once", async () => {
    const store = createMemoryDigestStore();
    for (let u = 0; u < 20; u++) await hold({ store, userId: `u${u}`, count: 2 });
    const seen = new Map<string, number>();
    const deliver = async ({
      items,
    }: {
      items: Array<{ id: string }>;
    }): Promise<DigestDeliveryOutcome> => {
      await Promise.resolve();
      for (const item of items) seen.set(item.id, (seen.get(item.id) ?? 0) + 1);
      return { outcome: "delivered" };
    };
    // Three pods, each with a small claim limit so they interleave.
    await Promise.all(
      ["a", "b", "c"].map(async (pod) => {
        for (let tick = 0; tick < 4; tick++) {
          await flushDueDigests({
            store,
            logger,
            now: () => T0,
            claimToken: `${pod}-${tick}`,
            limit: 7,
            deliver,
          });
        }
      }),
    );
    expect(seen.size).toBe(40);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
  });

  it("a tick that outlives the lease sends nothing a second tick took over", async () => {
    const store = createMemoryDigestStore();
    const people = Array.from({ length: 12 }, (_, i) => `u${i}`);
    for (const userId of people) await hold({ store, userId });
    let at = T0;
    const seen: string[] = [];
    const flush = (claimToken: string, slow: boolean) =>
      flushDueDigests({
        store,
        logger,
        now: () => at,
        claimToken,
        deliver: async ({ userId }) => {
          seen.push(userId);
          if (slow && seen.length === 5) {
            // The first sends took longer than the lease: another tick starts.
            at = new Date(T0.getTime() + DIGEST_CLAIM_LEASE_MS + 1);
            await flush("second", false);
          }
          await Bun.sleep(0);
          return { outcome: "delivered" };
        },
      });
    await flush("first", true);
    // What was not sent yet went out once, through the second tick.
    for (const userId of people.slice(5)) {
      expect(seen.filter((id) => id === userId)).toEqual([userId]);
    }
  });

  it("a failed delivery is retried with backoff, then given up after max attempts", async () => {
    const store = createMemoryDigestStore();
    await hold({ store });
    const fail = async (): Promise<DigestDeliveryOutcome> => ({
      outcome: "failed",
      error: "boom",
    });

    let now = T0;
    const first = await flushDueDigests({ store, logger, now: () => now, claimToken: "1", deliver: fail });
    expect(first.digestsFailed).toBe(1);
    expect(store.rows[0]?.deliveredAt).toBeNull();
    expect(store.rows[0]?.attempts).toBe(1);
    expect(store.rows[0]?.releaseAt.getTime()).toBe(
      T0.getTime() + digestRetryDelayMs({ attempts: 0 }),
    );

    // Not due again before the backoff elapsed.
    expect(
      (await flushDueDigests({ store, logger, now: () => now, claimToken: "1b", deliver: fail })).claimed,
    ).toBe(0);

    now = new Date(store.rows[0]!.releaseAt.getTime());
    await flushDueDigests({ store, logger, now: () => now, claimToken: "2", deliver: fail });
    expect(store.rows[0]?.attempts).toBe(2);

    now = new Date(store.rows[0]!.releaseAt.getTime());
    const last = await flushDueDigests({ store, logger, now: () => now, claimToken: "3", deliver: fail });
    expect(last.itemsGivenUp).toBe(1);
    expect(store.rows[0]?.deliveredAt).not.toBeNull();
  });

  it("a permanent failure is given up at once, and a channel's wait is honored", async () => {
    const deliverOnce = async (outcome: DigestDeliveryOutcome) => {
      const store = createMemoryDigestStore();
      await hold({ store });
      const result = await flushDueDigests({
        store,
        logger,
        now: () => T0,
        claimToken: "t",
        deliver: async () => outcome,
      });
      return { store, result };
    };
    const gone = await deliverOnce({ outcome: "failed", error: "no", failure: "permanent" });
    expect(gone.result.itemsGivenUp).toBe(1);
    expect(gone.store.rows[0]?.deliveredAt).not.toBeNull();

    const limited = await deliverOnce({
      outcome: "failed",
      error: "429",
      failure: "retryable",
      retryAfterMs: 20 * 60_000,
    });
    expect(limited.result.itemsGivenUp).toBe(0);
    expect(limited.store.rows[0]?.releaseAt).toEqual(new Date(T0.getTime() + 20 * 60_000));
  });

  it("a thrown delivery counts as a failure instead of crashing the tick", async () => {
    const store = createMemoryDigestStore();
    await hold({ store });
    const result = await flushDueDigests({
      store,
      logger,
      now: () => T0,
      claimToken: "t",
      deliver: async () => {
        throw new Error("network");
      },
    });
    expect(result.digestsFailed).toBe(1);
  });

  it("a dropped digest (channel gone) is finished, not retried forever", async () => {
    const store = createMemoryDigestStore();
    await hold({ store });
    const result = await flushDueDigests({
      store,
      logger,
      now: () => T0,
      claimToken: "t",
      deliver: async () => ({ outcome: "dropped", reason: "channel disabled" }),
    });
    expect(result.digestsDropped).toBe(1);
    expect(store.rows[0]?.deliveredAt).not.toBeNull();
  });

  it("a crashed pod's claim becomes reclaimable after the lease", async () => {
    const store = createMemoryDigestStore();
    await hold({ store });
    // Pod A claims and dies without settling.
    await store.claimDue({ now: T0, claimToken: "dead", limit: 10, leaseMs: DIGEST_CLAIM_LEASE_MS });
    const early = await flushDueDigests({
      store,
      logger,
      now: () => new Date(T0.getTime() + 60_000),
      claimToken: "b1",
      deliver: async () => ({ outcome: "delivered" }),
    });
    expect(early.claimed).toBe(0);

    const later = await flushDueDigests({
      store,
      logger,
      now: () => new Date(T0.getTime() + DIGEST_CLAIM_LEASE_MS + 1),
      claimToken: "b2",
      deliver: async () => ({ outcome: "delivered" }),
    });
    expect(later.digestsDelivered).toBe(1);
  });

  it("a stalled pod that lost its claim cannot settle the rows (token mismatch)", async () => {
    const store = createMemoryDigestStore();
    await hold({ store });
    const [item] = await store.claimDue({ now: T0, claimToken: "old", limit: 1, leaseMs: 1000 });
    // New pod reclaims after the lease.
    await store.claimDue({ now: new Date(T0.getTime() + 5000), claimToken: "new", limit: 1, leaseMs: 1000 });
    expect(await store.finish({ ids: [item!.id], claimToken: "old", now: T0 })).toBe(0);
    expect(await store.finish({ ids: [item!.id], claimToken: "new", now: T0 })).toBe(1);
  });
});

describe("releaseNow", () => {
  it("makes a user's pending items due immediately", async () => {
    const store = createMemoryDigestStore();
    await hold({ store, releaseAt: new Date(T0.getTime() + 3_600_000) });
    await store.releaseNow({ userId: "u1", now: T0 });
    const result = await flushDueDigests({
      store,
      logger,
      now: () => T0,
      claimToken: "t",
      deliver: async () => ({ outcome: "delivered" }),
    });
    expect(result.digestsDelivered).toBe(1);
  });
});

describe("routeDigestDelivery (people and team channels share the flush)", () => {
  it("routes team channel recipients to the team deliverer and everyone else to the person one", async () => {
    const calls: string[] = [];
    const deliver = routeDigestDelivery({
      person: async ({ userId }) => {
        calls.push(`person:${userId}`);
        return { outcome: "delivered" };
      },
      teamChannel: async ({ channelId, items }) => {
        calls.push(`team:${channelId}:${items.length}`);
        return { outcome: "delivered" };
      },
    });
    await deliver({ userId: "user-1", strategyQualifiedId: "s", items: [] });
    await deliver({ userId: teamChannelRecipient("ch-9"), strategyQualifiedId: "s", items: [] });
    expect(calls).toEqual(["person:user-1", "team:ch-9:0"]);
  });
});
