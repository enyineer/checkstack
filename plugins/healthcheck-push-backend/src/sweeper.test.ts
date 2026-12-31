import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import type { ClaimedMiss } from "./endpoint-store";
import { missIdempotencyKey, sweepMissedPings, type SweepStore } from "./sweeper";
import { createFakeRecorder, pushConfig } from "./test-support";

const NOW = new Date("2025-01-01T12:00:00Z");
const DEADLINE = new Date("2025-01-01T11:05:00Z");

const miss = (overrides: Partial<ClaimedMiss> = {}): ClaimedMiss => ({
  id: "ep-1",
  slice: { configurationId: "cfg-1", systemId: "sys-1", environmentId: null },
  deadline: DEADLINE,
  lastStartAt: null,
  ...overrides,
});

function fakeStore(claims: ClaimedMiss[]) {
  const calls = {
    advanced: [] as Array<{ id: string; fromDeadline: Date; nextDeadline: Date }>,
    unclaimed: [] as Array<{ id: string; deadline: Date }>,
    removed: [] as string[],
  };
  let pending = [...claims];
  const store: SweepStore = {
    dbNow: async () => NOW,
    claimDue: async ({ limit }) => {
      const batch = pending.slice(0, limit);
      pending = pending.slice(limit);
      return batch;
    },
    advanceAfterMiss: async (args) => {
      calls.advanced.push(args);
    },
    unclaim: async (args) => {
      calls.unclaimed.push(args);
    },
    removeById: async ({ id }) => {
      calls.removed.push(id);
    },
  };
  return { store, calls };
}

const logger = createMockLogger() as never;

describe("sweepMissedPings", () => {
  it("records one unhealthy run stamped at the deadline, then advances to the next window", async () => {
    const { store, calls } = fakeStore([miss()]);
    const recorder = createFakeRecorder();
    const result = await sweepMissedPings({ store, recorder, logger });

    expect(result).toEqual({ recorded: 1, skipped: 0 });
    expect(recorder.missed).toHaveLength(1);
    // Stamped at the deadline the call was due, not when the sweeper noticed.
    expect(recorder.missed[0]!.deadline).toEqual(DEADLINE);
    expect(recorder.missed[0]!.message).toContain("No call arrived by 2025-01-01T11:05:00.000Z");
    expect(calls.advanced).toEqual([
      {
        id: "ep-1",
        fromDeadline: DEADLINE,
        // One window on from the missed deadline (the first one in the future).
        nextDeadline: new Date("2025-01-01T12:05:00Z"),
      },
    ]);
  });

  it("names a run that started and never finished", async () => {
    const { store } = fakeStore([miss({ lastStartAt: new Date("2025-01-01T10:00:00Z") })]);
    const recorder = createFakeRecorder({
      config: pushConfig({ expectStartPing: true, maxRunSeconds: 600 }),
    });
    await sweepMissedPings({ store, recorder, logger });
    expect(recorder.missed[0]!.message).toContain("did not finish within 10 minutes");
  });

  it("names the start of the run that did not finish, not of a later one", async () => {
    const { store } = fakeStore([miss({ lastStartAt: new Date("2025-01-01T11:04:00Z") })]);
    const recorder = createFakeRecorder({
      config: pushConfig({ expectStartPing: true, maxRunSeconds: 600 }),
    });
    await sweepMissedPings({ store, recorder, logger });
    expect(recorder.missed[0]!.message).toContain("started at 2025-01-01T10:55:00.000Z");
  });

  it("keeps the endpoint when its state cannot be read, and tries again", async () => {
    const { store, calls } = fakeStore([miss()]);
    const recorder = createFakeRecorder();
    recorder.getSliceState = async () => {
      throw new Error("catalog down");
    };
    expect(await sweepMissedPings({ store, recorder, logger })).toEqual({ recorded: 0, skipped: 0 });
    expect(calls.removed).toEqual([]);
    expect(calls.unclaimed).toEqual([{ id: "ep-1", deadline: DEADLINE }]);
  });

  it("skips a paused check but still advances, so resuming owes no miss", async () => {
    const { store, calls } = fakeStore([miss()]);
    const recorder = createFakeRecorder();
    recorder.state = {
      kind: "inactive",
      reason: "paused",
      strategyId: "x",
      config: { ...pushConfig() },
      collectors: [],
    };
    const result = await sweepMissedPings({ store, recorder, logger });
    expect(result).toEqual({ recorded: 0, skipped: 1 });
    expect(recorder.missed).toHaveLength(0);
    expect(calls.advanced).toHaveLength(1);
  });

  it("skips a system in maintenance but still advances", async () => {
    const { store, calls } = fakeStore([miss()]);
    const recorder = createFakeRecorder();
    recorder.inMaintenance = true;
    const result = await sweepMissedPings({ store, recorder, logger });
    expect(result).toEqual({ recorded: 0, skipped: 1 });
    expect(recorder.missed).toHaveLength(0);
    expect(calls.advanced).toHaveLength(1);
  });

  it("removes the endpoint of an assignment that is gone", async () => {
    const { store, calls } = fakeStore([miss()]);
    const recorder = createFakeRecorder();
    recorder.state = { kind: "unassigned" };
    const result = await sweepMissedPings({ store, recorder, logger });
    expect(result).toEqual({ recorded: 0, skipped: 1 });
    expect(calls.removed).toEqual(["ep-1"]);
    expect(calls.advanced).toHaveLength(0);
  });

  it("gives the claim back when recording fails, so the next sweep retries", async () => {
    const { store, calls } = fakeStore([miss()]);
    const recorder = createFakeRecorder();
    recorder.failNextMiss = true;
    const result = await sweepMissedPings({ store, recorder, logger });
    expect(result).toEqual({ recorded: 0, skipped: 0 });
    expect(calls.unclaimed).toEqual([{ id: "ep-1", deadline: DEADLINE }]);
    expect(calls.advanced).toHaveLength(0);
  });

  it("one failing endpoint does not stop the others", async () => {
    const { store } = fakeStore([miss({ id: "a" }), miss({ id: "b" })]);
    const recorder = createFakeRecorder();
    recorder.failNextMiss = true;
    const result = await sweepMissedPings({ store, recorder, logger });
    expect(result.recorded).toBe(1);
  });

  it("drains every batch", async () => {
    const claims = Array.from({ length: 450 }, (_, index) => miss({ id: `ep-${index}` }));
    const { store } = fakeStore(claims);
    const recorder = createFakeRecorder();
    const result = await sweepMissedPings({ store, recorder, logger });
    expect(result.recorded).toBe(450);
  });

  it("does nothing when nothing is overdue", async () => {
    const { store } = fakeStore([]);
    const recorder = createFakeRecorder();
    expect(await sweepMissedPings({ store, recorder, logger })).toEqual({ recorded: 0, skipped: 0 });
  });
});

describe("idempotent missed runs", () => {
  it("records a window under one key, so a retry or a reclaim records it once", async () => {
    const recorder = createFakeRecorder();
    // The same window is claimed twice (a reclaim after a crash).
    const first = fakeStore([miss()]);
    const second = fakeStore([miss()]);
    await sweepMissedPings({ store: first.store, recorder, logger });
    await sweepMissedPings({ store: second.store, recorder, logger });
    expect(recorder.missed).toHaveLength(1);
    expect([...recorder.keys]).toEqual([missIdempotencyKey({ id: "ep-1", deadline: DEADLINE })]);
  });

  it("a different window has a different key", () => {
    expect(missIdempotencyKey({ id: "a", deadline: DEADLINE })).not.toBe(
      missIdempotencyKey({ id: "a", deadline: new Date(DEADLINE.getTime() + 1) }),
    );
  });
});
