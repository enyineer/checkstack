import { afterEach, describe, expect, test } from "bun:test";
import type { SatelliteAssignment } from "@checkstack/satellite-common";
import { Scheduler, type RunOutcome, type ScheduledRun } from "./scheduler";

const assignment = (
  overrides: Partial<SatelliteAssignment> = {},
): SatelliteAssignment => ({
  configId: "cfg-1",
  systemId: "sys-1",
  strategyId: "http",
  config: { url: "old" },
  intervalSeconds: 60,
  ...overrides,
});

let scheduler: Scheduler | undefined;
afterEach(() => {
  scheduler?.updateAssignments([]);
  scheduler = undefined;
});

/** A scheduler that records what ran; `run` decides how a run ends. */
function start({
  run = async () => "done",
}: { run?: (scheduled: ScheduledRun) => Promise<RunOutcome> } = {}) {
  const started: { name: string; at: number }[] = [];
  const delivered: string[] = [];
  const created = new Scheduler({
    onExecute: async (scheduled, { isSuperseded }) => {
      const name = `${scheduled.assignment.configId}:${String(scheduled.assignment.config.url)}`;
      started.push({ name, at: performance.now() });
      const outcome = await run(scheduled);
      if (outcome === "done" && !isSuperseded()) delivered.push(name);
      return outcome;
    },
  });
  scheduler = created;
  return { scheduler: created, started, delivered, names: () => started.map((s) => s.name) };
}

/** A promise with its resolver. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

describe("Scheduler", () => {
  test("a new check runs at once, then on its interval", async () => {
    const s = start();
    s.scheduler.updateAssignments([assignment({ intervalSeconds: 0.05 })]);
    await Bun.sleep(130);
    expect(s.started.length).toBeGreaterThanOrEqual(2);
    expect(s.started.length).toBeLessThanOrEqual(4);
  });

  test("a changed config replaces the old one", async () => {
    const s = start();
    s.scheduler.updateAssignments([assignment({ intervalSeconds: 0.05 })]);
    await Bun.sleep(20);
    s.scheduler.updateAssignments([
      assignment({ intervalSeconds: 60, config: { url: "new" } }),
    ]);
    await Bun.sleep(150);
    expect(s.names()).toEqual(["cfg-1:old", "cfg-1:new"]);
  });

  test("changed environment fields and system metadata count as a change", async () => {
    const environments = (host: string) => [
      { id: "prod", name: "Production", fields: { host } },
    ];
    const s = start();
    s.scheduler.updateAssignments([assignment({ environments: environments("a") })]);
    await Bun.sleep(20);
    s.scheduler.updateAssignments([assignment({ environments: environments("b") })]);
    await Bun.sleep(20);
    s.scheduler.updateAssignments([
      assignment({ environments: environments("b"), systemMetadata: { x: "1" } }),
    ]);
    await Bun.sleep(20);
    expect(s.started).toHaveLength(3);
  });

  test("an unchanged check keeps its rhythm, whatever happens to the others", async () => {
    const prod = { id: "prod", name: "Production" };
    const s = start();
    s.scheduler.updateAssignments([assignment({ environments: [prod] })]);
    await Bun.sleep(20);
    s.scheduler.updateAssignments([
      assignment({ environments: [prod, { id: "stage", name: "Staging" }] }),
      assignment({ configId: "cfg-2" }),
    ]);
    await Bun.sleep(150);
    expect(s.names()).toEqual(["cfg-1:old", "cfg-1:old", "cfg-2:old"]);
    expect(s.scheduler.activeCount).toBe(3);
  });

  test("a reconnect does not run an unchanged check early", async () => {
    const s = start();
    s.scheduler.updateAssignments([assignment()]);
    await Bun.sleep(20);
    s.scheduler.stop();
    s.scheduler.updateAssignments([assignment()]);
    await Bun.sleep(50);
    expect(s.started).toHaveLength(1);
  });

  test("a check that came due while disconnected runs after the reconnect", async () => {
    const s = start();
    s.scheduler.updateAssignments([assignment({ intervalSeconds: 0.05 })]);
    await Bun.sleep(20);
    s.scheduler.stop();
    await Bun.sleep(80);
    expect(s.started).toHaveLength(1);
    s.scheduler.updateAssignments([assignment({ intervalSeconds: 0.05 })]);
    await Bun.sleep(20);
    expect(s.started).toHaveLength(2);
  });

  test("a run still in progress is never overlapped", async () => {
    const { open, opened } = gate();
    const s = start({
      run: async () => {
        await opened;
        return "done";
      },
    });
    s.scheduler.updateAssignments([assignment({ intervalSeconds: 0.03 })]);
    await Bun.sleep(150);
    expect(s.started).toHaveLength(1);
    open();
    await Bun.sleep(60);
    expect(s.started.length).toBeGreaterThan(1);
  });

  test("a changed check waits for the run in progress and discards its result", async () => {
    const { open, opened } = gate();
    const s = start({
      run: async (scheduled) => {
        if (scheduled.assignment.config.url === "old") await opened;
        return "done";
      },
    });
    s.scheduler.updateAssignments([assignment()]);
    await Bun.sleep(20);
    s.scheduler.updateAssignments([assignment({ config: { url: "new" } })]);
    await Bun.sleep(20);
    expect(s.names()).toEqual(["cfg-1:old"]);
    open();
    await Bun.sleep(20);
    expect(s.names()).toEqual(["cfg-1:old", "cfg-1:new"]);
    expect(s.delivered).toEqual(["cfg-1:new"]);
  });

  test("a removed check's last result is discarded, a disconnected one's is not", async () => {
    const { open, opened } = gate();
    const s = start({
      run: async () => {
        await opened;
        return "done";
      },
    });
    s.scheduler.updateAssignments([
      assignment(),
      assignment({ configId: "removed" }),
    ]);
    await Bun.sleep(130);
    s.scheduler.updateAssignments([assignment()]);
    s.scheduler.stop();
    open();
    await Bun.sleep(10);
    expect(s.delivered).toEqual(["cfg-1:old"]);
  });

  test("a skipped run is tried again soon, not an interval later", async () => {
    let first = true;
    const s = start({
      run: async () => {
        const outcome = first ? "skipped" : "done";
        first = false;
        return outcome;
      },
    });
    s.scheduler.updateAssignments([assignment({ intervalSeconds: 3600 })]);
    await Bun.sleep(1100);
    expect(s.started).toHaveLength(2);
  });

  test("an interval longer than a timer can hold does not fire at once", async () => {
    const s = start();
    s.scheduler.updateAssignments([
      assignment({ intervalSeconds: 30 * 24 * 3600 }),
    ]);
    await Bun.sleep(100);
    expect(s.started).toHaveLength(1);
  });

  test("checks that start together are spread out", async () => {
    const s = start();
    s.scheduler.updateAssignments(
      ["a", "b", "c"].map((configId) => assignment({ configId })),
    );
    await Bun.sleep(260);
    expect(s.names()).toEqual(["a:old", "b:old", "c:old"]);
    expect(s.started[2].at - s.started[0].at).toBeGreaterThan(150);
  });
});
