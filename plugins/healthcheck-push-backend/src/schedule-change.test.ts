import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import type { PushConfig } from "./config";
import { createScheduleChangeListener } from "./schedule-change";
import { deadlineAfter, deadlineAfterMiss, pendingDeadline } from "./schedule";
import { createFakeRecorder, endpointRow, pushConfig } from "./test-support";

const PING = new Date("2025-01-01T10:00:00Z");
const NOW = new Date("2025-01-01T10:20:00Z");
const endpoint = { createdAt: PING, lastPingAt: PING, lastStartAt: null };

describe("pendingDeadline", () => {
  it("follows the new schedule from the last call", () => {
    expect(pendingDeadline({ config: pushConfig({ everyMinutes: 1440 }), endpoint, now: NOW })).toEqual(
      new Date("2025-01-02T10:05:00Z"),
    );
    expect(
      pendingDeadline({ config: pushConfig({ schedule: "cron", cron: "0 12 * * *" }), endpoint, now: NOW }),
    ).toEqual(new Date("2025-01-01T12:05:00Z"));
  });

  it("gives the same deadline again when the schedule did not change, also after misses", () => {
    for (const config of [pushConfig({ everyMinutes: 7 }), pushConfig({ schedule: "cron", cron: "*/7 * * * *" })]) {
      const first = deadlineAfter({ config, from: PING });
      expect(pendingDeadline({ config, endpoint, now: new Date(first.getTime() - 1) })).toEqual(first);
      const afterMiss = deadlineAfterMiss({ config, missedDeadline: first, now: NOW });
      expect(pendingDeadline({ config, endpoint, now: NOW })).toEqual(afterMiss);
    }
  });

  it("does not hold a window against the job that passed before the edit", () => {
    const now = new Date("2025-01-15T00:00:00Z");
    const next = pendingDeadline({ config: pushConfig({ everyMinutes: 60 }), endpoint, now });
    expect(next!.getTime()).toBeGreaterThan(now.getTime());
    expect(next!.getTime() - now.getTime()).toBeLessThanOrEqual(3_600_000);
  });

  it("watches a started run by the current longest run", () => {
    const running = { ...endpoint, lastStartAt: new Date("2025-01-01T10:10:00Z") };
    expect(
      pendingDeadline({ config: pushConfig({ expectStartPing: true, maxRunSeconds: 1800 }), endpoint: running, now: NOW }),
    ).toEqual(new Date("2025-01-01T10:40:00Z"));
    // Not watched any more: back to the regular schedule.
    expect(pendingDeadline({ config: pushConfig(), endpoint: running, now: NOW })).toEqual(
      new Date("2025-01-01T11:05:00Z"),
    );
  });

  it("before the first call, something is due only when the check asks for it", () => {
    const fresh = { ...endpoint, lastPingAt: null };
    expect(pendingDeadline({ config: pushConfig(), endpoint: fresh, now: NOW })).toBeNull();
    expect(
      pendingDeadline({ config: pushConfig({ alertBeforeFirstPing: true }), endpoint: fresh, now: NOW }),
    ).toEqual(new Date("2025-01-01T11:05:00Z"));
  });
});

describe("an edited check", () => {
  function setup({ config, nextDeadline }: { config: PushConfig; nextDeadline: Date | null }) {
    const moves: Array<{ id: string; from: Date | null; to: Date | null }> = [];
    const recorder = createFakeRecorder({ config });
    const listener = createScheduleChangeListener({
      store: {
        dbNow: async () => NOW,
        listForConfiguration: async ({ configurationId }) =>
          configurationId === "cfg-1" ? [endpointRow({ lastPingAt: PING, nextDeadline })] : [],
        moveDeadline: async (move) => {
          moves.push(move);
        },
      },
      recorder,
      logger: createMockLogger() as never,
    });
    const edited = () => listener({ resourceType: healthCheckResourceTypes.configuration, ids: ["cfg-1"] });
    return { moves, recorder, listener, edited };
  }
  const HOURLY = new Date("2025-01-01T11:05:00Z");

  it("moves the pending deadline to the new schedule", async () => {
    const { moves, edited } = setup({ config: pushConfig({ everyMinutes: 1440 }), nextDeadline: HOURLY });
    await edited();
    expect(moves).toEqual([{ id: "ep-1", from: HOURLY, to: new Date("2025-01-02T10:05:00Z") }]);
  });

  it("leaves it alone when nothing about the schedule changed", async () => {
    const { moves, edited } = setup({ config: pushConfig(), nextDeadline: HOURLY });
    await edited();
    expect(moves).toEqual([]);
  });

  it("an edit of something else does not extend a run that never finished", async () => {
    const { moves, listener } = setup({
      config: pushConfig({ everyMinutes: 1440 }),
      nextDeadline: HOURLY,
    });
    const edit = { resourceType: healthCheckResourceTypes.configuration, ids: ["cfg-1"] };
    await listener({ ...edit, changedFields: ["name"] });
    expect(moves).toEqual([]);
    await listener({ ...edit, changedFields: ["name", "config"] });
    expect(moves).toHaveLength(1);
  });

  it("leaves a call that is already overdue to the sweeper", async () => {
    const { moves, edited } = setup({
      config: pushConfig({ everyMinutes: 1440 }),
      nextDeadline: new Date(NOW.getTime() - 1000),
    });
    await edited();
    expect(moves).toEqual([]);
  });

  it("ignores other resources and checks that are gone", async () => {
    const { moves, recorder, listener, edited } = setup({
      config: pushConfig({ everyMinutes: 1440 }),
      nextDeadline: HOURLY,
    });
    await listener({ resourceType: "catalog.system", ids: ["cfg-1"] });
    recorder.state = { kind: "unassigned" };
    await edited();
    expect(moves).toEqual([]);
  });
});
