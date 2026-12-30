import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { SYSTEM_ACTOR, defineHook } from "@checkstack/common";
import {
  createMockLogger,
  createMockQueueManager,
} from "@checkstack/test-utils-backend";
import { EventBus } from "./event-bus";
import {
  createHookOutboxRelay,
  outboxBackoffMs,
  type HookOutboxRow,
  type HookOutboxStore,
} from "./hook-outbox";

/** An in-memory store with the same lease semantics as the Postgres one. */
function fakeStore() {
  const rows: (HookOutboxRow & { claimedUntil?: number; dispatched?: boolean })[] = [];
  let nextId = 1;
  const store: HookOutboxStore = {
    insert: async ({ hookId, queueId, payload, meta }) => {
      rows.push({ id: nextId++, hookId, queueId, payload, meta, attempts: 0 });
    },
    claim: async ({ now, leaseMs, limit }) => {
      const due = rows
        .filter((r) => !r.dispatched && (r.claimedUntil === undefined || r.claimedUntil < now.getTime()))
        .slice(0, limit);
      for (const r of due) {
        r.claimedUntil = now.getTime() + leaseMs;
        r.attempts += 1;
      }
      return due.map((r) => ({ ...r }));
    },
    markDispatched: async ({ ids }) => {
      for (const r of rows) if (ids.includes(r.id)) r.dispatched = true;
    },
    markFailed: async ({ id, attempts, now }) => {
      const r = rows.find((x) => x.id === id)!;
      r.claimedUntil = now.getTime() + outboxBackoffMs({ attempts });
    },
    prune: async () => {},
  };
  return { rows, store };
}

const logger = createMockLogger();
const executor = { execute: async () => undefined };
const hook = defineHook({
  plugin: { pluginId: "test" },
  id: "thing.created",
  version: 1,
  description: "x",
  outbox: true,
  payload: z.object({ id: z.string() }),
});

async function busWith({ store }: { store: HookOutboxStore }) {
  const queueManager = createMockQueueManager();
  const bus = new EventBus(queueManager, logger);
  const relay = bus.configureOutbox({ store, executor });
  const seen: string[] = [];
  await bus.subscribe({
    pluginId: "p",
    hook,
    listener: async ({ id }) => {
      seen.push(id);
    },
    options: { mode: "work-queue", workerGroup: "g", staleAfterSeconds: "never" },
  });
  return { bus, relay, seen, queueManager };
}

describe("hook outbox", () => {
  it("an outbox hook is recorded, not enqueued, until the relay runs", async () => {
    const { rows, store } = fakeStore();
    const { bus, relay, seen } = await busWith({ store });
    await bus.emit({ hook, payload: { id: "a" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ hookId: "test.thing.created", queueId: "test.thing.created", meta: { actor: SYSTEM_ACTOR } });
    await new Promise((r) => setTimeout(r, 30));
    expect(seen).toEqual([]);
    await relay.drain();
    await new Promise((r) => setTimeout(r, 30));
    expect(seen).toEqual(["a"]);
    expect(rows[0]!.dispatched).toBe(true);
  });

  it("an emit never throws when the bus is down; the relay retries and delivers once it is back", async () => {
    const { rows, store } = fakeStore();
    const queueManager = createMockQueueManager();
    const real = queueManager.getQueue.bind(queueManager);
    let down = true;
    queueManager.getQueue = ((name: string) => ({
      ...real(name),
      enqueue: async (args: Parameters<ReturnType<typeof real>["enqueue"]>[0]) => {
        if (down) throw new Error("bus down");
        return real(name).enqueue(args);
      },
    })) as typeof queueManager.getQueue;
    const bus = new EventBus(queueManager, logger);
    let clock = 1_000_000;
    const relay = bus.configureOutbox({ store, executor, relayOptions: { now: () => new Date(clock) } });
    const seen: string[] = [];
    await bus.subscribe({
      pluginId: "p",
      hook,
      listener: async ({ id }) => {
        seen.push(id);
      },
      options: { mode: "work-queue", workerGroup: "g", staleAfterSeconds: "never" },
    });

    await bus.emit({ hook, payload: { id: "a" } }); // does not throw
    await relay.drain();
    expect(rows[0]!.dispatched).toBeUndefined(); // failed, kept for retry
    down = false;
    await relay.drain(); // still inside the backoff window
    expect(rows[0]!.dispatched).toBeUndefined();
    clock += 10_000;
    await relay.drain();
    await new Promise((r) => setTimeout(r, 30));
    expect(rows[0]!.dispatched).toBe(true);
    expect(seen).toEqual(["a"]);
  });

  it("two pods relaying one outbox deliver each row once", async () => {
    const { rows, store } = fakeStore();
    const delivered: number[] = [];
    const deliver = async (row: HookOutboxRow) => {
      await new Promise((r) => setTimeout(r, 5));
      delivered.push(row.id);
    };
    const podA = createHookOutboxRelay({ store, deliver, logger });
    const podB = createHookOutboxRelay({ store, deliver, logger });
    for (let i = 0; i < 20; i++) {
      await store.insert({ executor, hookId: "h", queueId: "h", payload: { i }, meta: { actor: SYSTEM_ACTOR } });
    }
    await Promise.all([podA.drain(), podB.drain()]);
    expect(delivered.toSorted((a, b) => a - b)).toEqual(rows.map((r) => r.id));
  });

  it("a non-outbox hook still enqueues directly", async () => {
    const { rows, store } = fakeStore();
    const direct = defineHook({ plugin: { pluginId: "test" }, id: "thing.deleted", payload: z.object({ id: z.string() }) });
    const queueManager = createMockQueueManager();
    const bus = new EventBus(queueManager, logger);
    bus.configureOutbox({ store, executor });
    const seen: string[] = [];
    await bus.subscribe({ pluginId: "p", hook: direct, listener: async ({ id }) => { seen.push(id); }, options: { mode: "work-queue", workerGroup: "g", staleAfterSeconds: "never" } });
    await bus.emit({ hook: direct, payload: { id: "x" } });
    await new Promise((r) => setTimeout(r, 30));
    expect(rows).toHaveLength(0);
    expect(seen).toEqual(["x"]);
  });

  it("backs off 1s, 2s, 4s and caps at 5 minutes", () => {
    expect([1, 2, 3].map((attempts) => outboxBackoffMs({ attempts }))).toEqual([1000, 2000, 4000]);
    expect(outboxBackoffMs({ attempts: 30 })).toBe(300_000);
  });
});

describe("hook outbox across instances", () => {
  it("an instance without a listener still queues the row for those that have one", async () => {
    const { rows, store } = fakeStore();
    const queueManager = createMockQueueManager();
    const emitting = new EventBus(queueManager, logger);
    emitting.configureOutbox({ store, executor });
    const seen: string[] = [];
    await emitting.subscribe({
      pluginId: "p",
      hook,
      listener: async ({ id }) => {
        seen.push(id);
      },
      options: { mode: "work-queue", workerGroup: "g", staleAfterSeconds: "never" },
    });
    await emitting.emit({ hook, payload: { id: "a" } });

    // Another instance of the cluster (no listener) claims the row.
    const other = new EventBus(queueManager, logger);
    await other.configureOutbox({ store, executor }).drain();
    await new Promise((r) => setTimeout(r, 30));

    expect(rows[0]!.dispatched).toBe(true);
    expect(seen).toEqual(["a"]);
  });
});
