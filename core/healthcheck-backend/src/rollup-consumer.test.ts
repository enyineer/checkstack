import { describe, it, expect, mock } from "bun:test";
import {
  setupRollupConsumer,
  encodeRollupDebounceJobId,
  type HealthRollupJobPayload,
} from "./rollup-consumer";
import { encodeHealthEntityId } from "@checkstack/healthcheck-backend-api";
import type { OnEntityChanged } from "@checkstack/automation-backend-api";
import type { EntityChanged } from "@checkstack/automation-common";
import { createWorkerRegistrar } from "@checkstack/test-utils-backend";
import type { QueueManager } from "@checkstack/queue-api";

describe("encodeRollupDebounceJobId", () => {
  it("coalesces changes in the same window to one jobId", () => {
    const a = encodeRollupDebounceJobId({ systemId: "s1", now: 10_000, windowMs: 2000 });
    const b = encodeRollupDebounceJobId({ systemId: "s1", now: 11_500, windowMs: 2000 });
    expect(a).toBe(b);
    expect(a).toBe("healthrollup:s1:5");
  });

  it("uses a fresh jobId for the next window", () => {
    const a = encodeRollupDebounceJobId({ systemId: "s1", now: 10_000, windowMs: 2000 });
    const b = encodeRollupDebounceJobId({ systemId: "s1", now: 12_500, windowMs: 2000 });
    expect(a).not.toBe(b);
  });

  it("keys distinct systems separately", () => {
    const a = encodeRollupDebounceJobId({ systemId: "s1", now: 10_000, windowMs: 2000 });
    const b = encodeRollupDebounceJobId({ systemId: "s2", now: 10_000, windowMs: 2000 });
    expect(a).not.toBe(b);
  });
});

interface Harness {
  enqueue: ReturnType<typeof mock>;
  consumeHandler: (job: { data: HealthRollupJobPayload }) => Promise<void>;
  changeHandler: (change: EntityChanged) => Promise<void>;
  getSystemHealthStatus: ReturnType<typeof mock>;
  broadcast: ReturnType<typeof mock>;
  reconcile: ReturnType<typeof mock>;
  invalidateSystem: ReturnType<typeof mock>;
  stored: ReturnType<typeof mock>;
}

async function setup(opts: {
  /** The status last announced for the system; omitted, none was. */
  announced?: string;
  /** The status the recompute finds. */
  status?: string;
  now?: number;
  /** The change event cannot be sent. */
  sendFails?: boolean;
} = {}): Promise<Harness> {
  const view = (status: string) => ({ status, checkStatuses: [] });
  const getSystemHealthStatus = mock(async () => view(opts.status ?? "healthy"));

  // The announced states, as the one row this system has.
  const announcedRows = opts.announced
    ? [
        {
          entityId: "s1",
          state: { ...view(opts.announced), healthyChecks: 0, totalChecks: 0 },
        },
      ]
    : [];
  const stored = mock((_values: { state: unknown }) => ({
    onConflictDoUpdate: async () => {},
    onConflictDoNothing: async () => {},
  }));
  const db = {
    select: () => ({ from: () => ({ where: async () => announcedRows }) }),
    insert: () => ({ values: stored }),
  };
  const healthEntity = {
    mutate: async ({
      previous,
      apply,
    }: {
      previous?: () => Promise<unknown>;
      apply: () => Promise<unknown>;
    }) => {
      await previous?.();
      await apply();
      if (opts.sendFails) throw new Error("event bus down");
    },
  };

  const enqueue = mock(async () => "job-id");
  let consumeHandler!: (job: { data: HealthRollupJobPayload }) => Promise<void>;
  const queue = {
    enqueue,
    consume: mock(
      async ({
        consumer: handler,
      }: {
        consumer: (job: { data: HealthRollupJobPayload }) => Promise<void>;
      }) => {
        consumeHandler = handler;
      },
    ),
  };
  const queueManager = {
    getQueue: mock((name: string) => {
      expect(name).toBe("health-rollup");
      return queue;
    }),
  } as unknown as QueueManager;

  let changeHandler!: (change: EntityChanged) => Promise<void>;
  const onEntityChanged = mock((input: Parameters<OnEntityChanged>[0]) => {
    changeHandler = input.handler as (c: EntityChanged) => Promise<void>;
    return async () => {};
  }) as unknown as OnEntityChanged;

  const broadcast = mock(async () => {});
  const reconcile = mock(async () => {});
  const invalidateSystem = mock(async () => {});

  await setupRollupConsumer({
    registerWorker: createWorkerRegistrar({ pluginId: "healthcheck", queueManager }),
    onEntityChanged,
    db: db as never,
    service: { getSystemHealthStatus } as never,
    advisoryLock: {
      withXactLock: async ({ fn }: { fn: () => Promise<unknown> }) => fn(),
    } as never,
    signalService: { broadcast } as never,
    cache: { reconcile, invalidateSystem } as never,
    getHealthEntity: () => healthEntity as never,
    logger: {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
    } as never,
    now: () => opts.now ?? 10_000,
  });

  return {
    enqueue,
    consumeHandler,
    changeHandler,
    getSystemHealthStatus,
    broadcast,
    reconcile,
    invalidateSystem,
    stored,
  };
}

describe("setupRollupConsumer subscription", () => {
  it("enqueues a debounced rollup job for a per-env health change", async () => {
    const h = await setup({ now: 10_000 });
    await h.changeHandler({
      kind: "health",
      id: encodeHealthEntityId({ systemId: "s1", environmentId: "prod" }),
      prev: null,
      next: { status: "unhealthy" },
    } as unknown as EntityChanged);

    expect(h.enqueue).toHaveBeenCalledTimes(1);
    expect(h.enqueue.mock.calls[0]![0]).toMatchObject({
      data: { systemId: "s1" },
    });
    expect(h.enqueue.mock.calls[0]![0].options).toMatchObject({
      jobId: "healthrollup:s1:5",
      startDelay: 2,
    });
  });

  it("IGNORES a bare-rollup change (feedback-loop guard)", async () => {
    const h = await setup();
    await h.changeHandler({
      kind: "health",
      id: encodeHealthEntityId({ systemId: "s1" }), // bare rollup id
      prev: null,
      next: { status: "unhealthy" },
    } as unknown as EntityChanged);

    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it("coalesces two per-env changes in the same window to one jobId", async () => {
    const h = await setup({ now: 10_000 });
    const mk = (env: string) =>
      ({
        kind: "health",
        id: encodeHealthEntityId({ systemId: "s1", environmentId: env }),
        prev: null,
        next: { status: "unhealthy" },
      }) as unknown as EntityChanged;

    await h.changeHandler(mk("prod"));
    await h.changeHandler(mk("staging"));

    // Both enqueue with the SAME jobId; the queue backend dedupes them.
    expect(h.enqueue).toHaveBeenCalledTimes(2);
    expect(h.enqueue.mock.calls[0]![0].options).toMatchObject({
      jobId: "healthrollup:s1:5",
    });
    expect(h.enqueue.mock.calls[1]![0].options).toMatchObject({
      jobId: "healthrollup:s1:5",
    });
  });
});

describe("setupRollupConsumer rollup recompute", () => {
  it("reconciles the cache + broadcasts SYSTEM_STATUS_CHANGED on a rollup status change", async () => {
    const h = await setup({ announced: "healthy", status: "unhealthy" });
    await h.consumeHandler({ data: { systemId: "s1" } });

    expect(h.getSystemHealthStatus).toHaveBeenCalled();
    // Reconcile is handed the FULL prev/next states; the change-gating (evict +
    // cluster broadcast only on a per-check vector change) lives inside the cache
    // (see cache.test.ts), so recompute always calls it with both states.
    expect(h.reconcile).toHaveBeenCalledTimes(1);
    expect(h.reconcile.mock.calls[0]![0]).toMatchObject({
      systemId: "s1",
      previous: { status: "healthy" },
      next: { status: "unhealthy" },
    });
    // The frontend signal IS gated here on the rollup-enum transition; the
    // per-check vector change also re-announces the system hub situation.
    expect(h.broadcast).toHaveBeenCalledTimes(2);
    expect(h.broadcast.mock.calls[1]![0].payload).toEqual({
      systemId: "s1",
      sourceId: "healthcheck",
    });
    const payload = h.broadcast.mock.calls[0]![0].payload as {
      systemId: string;
      previousStatus: string;
      newStatus: string;
    };
    expect(payload).toEqual({
      systemId: "s1",
      previousStatus: "healthy",
      newStatus: "unhealthy",
    });
  });

  it("does NOT broadcast the frontend signal when the rollup status is unchanged", async () => {
    const h = await setup({ announced: "degraded", status: "degraded" });
    await h.consumeHandler({ data: { systemId: "s1" } });

    // Nothing changed since the last announcement: no signal, no eviction.
    expect(h.broadcast).not.toHaveBeenCalled();
    expect(h.reconcile).not.toHaveBeenCalled();
    expect(h.stored).not.toHaveBeenCalled();
  });

  it("remembers a system that was never announced without reporting a change", async () => {
    const h = await setup({ status: "unhealthy" });
    await h.consumeHandler({ data: { systemId: "s1" } });

    expect(h.broadcast).not.toHaveBeenCalled();
    expect(h.invalidateSystem).toHaveBeenCalledWith("s1");
    expect(h.stored.mock.calls[0]![0]).toMatchObject({
      entityId: "s1",
      state: { status: "unhealthy" },
    });
  });

  it("fails the job when the change could not be sent, and keeps the change pending", async () => {
    const h = await setup({ announced: "healthy", status: "unhealthy", sendFails: true });
    await expect(h.consumeHandler({ data: { systemId: "s1" } })).rejects.toThrow("event bus down");
    // Not remembered as announced: the retried job finds the same change.
    expect(h.stored).not.toHaveBeenCalled();
    expect(h.broadcast).not.toHaveBeenCalled();
  });
});
