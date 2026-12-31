/** What automations do with timers and events from when no instance was running. */
import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import {
  AutomationDefinitionSchema,
  type EntityChanged,
} from "@checkstack/automation-common";
import { SYSTEM_ACTOR } from "@checkstack/common";
import type { AutomationStore } from "../automation-store";
import { createActionRegistry } from "../action-registry";
import { createDelayQueueWorker } from "./delay-queue";
import { armDwell } from "./dwell";
import { createDwellQueueWorker } from "./dwell-queue";
import { dispatchTrigger } from "./engine";
import { handleDispatchJob } from "./stage2-dispatch";
import { startStalledSweeper } from "./stalled-sweeper";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import { handleTriggerFiring } from "./trigger-subscriber";
import type { LoadedAutomation } from "./types";

const HOUR = 3_600_000;
const EVENT = "test.event";

function harness({
  actions,
  trigger = { event: EVENT },
  health,
}: {
  actions: unknown[];
  trigger?: Record<string, unknown>;
  health?: () => string;
}) {
  const registry = createActionRegistry();
  const rec = makeRecordingAction();
  registry.register(rec.definition, testPlugin);
  const made = makeDispatchDeps({ actions: registry });
  if (health) {
    made.deps.healthStateProvider = {
      getHealthState: async () => ({ status: health() }),
    } as never;
  }
  const automation: LoadedAutomation = {
    id: "auto-1",
    name: "Late",
    status: "enabled",
    runAs: "app",
    definition: AutomationDefinitionSchema.parse({
      name: "Late",
      triggers: [trigger],
      conditions: [],
      actions,
      mode: "parallel",
      max_runs: 10,
    }),
  };
  const automationStore = {
    getById: async () => automation,
    findEnabledByTriggerEvent: async () => [automation],
    listEnabled: async () => [automation],
  } as unknown as AutomationStore;
  const start = () =>
    dispatchTrigger(made.deps, {
      automation,
      triggerId: "test_event",
      triggerEventId: EVENT,
      payload: {},
      contextKey: "sys",
    });
  const sweep = async () => {
    const sweeper = startStalledSweeper({
      deps: made.deps,
      automationStore,
      logger: made.deps.logger,
      intervalMs: 1_000_000,
    });
    await sweeper.sweep();
    sweeper.stop();
  };
  return { ...made, automation, automationStore, start, sweep, calls: () => rec.calls.map((call) => call.value) };
}

const later = (ms: number) => setSystemTime(new Date(Date.now() + ms));
afterEach(() => {
  setSystemTime();
});

const DELAYED = [
  { action: "test.record", config: { value: "before" } },
  { delay: { seconds: 60 } },
  { action: "test.record", config: { value: "after" } },
];

describe("a delay that ran out while no instance ran", () => {
  it("continues after a short downtime", async () => {
    const h = harness({ actions: DELAYED });
    const run = await h.start();
    later(20 * 60_000);
    await h.sweep();
    expect(h.calls()).toEqual(["before", "after"]);
    expect(h.runs.runs.get(run.runId)!.status).toBe("success");
  });

  for (const path of ["the sweeper", "the queue job"] as const) {
    it(`ends the run instead of sending old news (${path})`, async () => {
      const h = harness({ actions: DELAYED });
      const run = await h.start();
      const [lock] = [...h.runs.waitLocks.values()];
      later(3 * 24 * HOUR);
      if (path === "the sweeper") await h.sweep();
      else {
        const worker = createDelayQueueWorker({
          deps: h.deps,
          automationStore: h.automationStore,
          logger: h.deps.logger,
        });
        const data = { runId: run.runId, waitLockId: lock!.id };
        const at = new Date();
        expect(
          await worker.handler({ data, job: { id: "j", data, timestamp: at, dueAt: at } }),
        ).toBe("stale");
      }
      expect(h.calls()).toEqual(["before"]);
      const ended = h.runs.runs.get(run.runId)!;
      expect(ended.status).toBe("failed");
      expect(ended.errorMessage).toMatch(/platform was not running/);
      expect(h.runs.waitLocks.size).toBe(0);
    });
  }

  it("ends a run whose pod died days ago instead of continuing it", async () => {
    const h = harness({ actions: DELAYED });
    const run = await h.start();
    h.runs.waitLocks.clear();
    h.runs.runs.get(run.runId)!.status = "running";
    later(3 * 24 * HOUR);
    await h.sweep();
    expect(h.calls()).toEqual(["before"]);
    expect(h.runs.runs.get(run.runId)!.status).toBe("failed");
  });
});

describe("an event that waited while no instance ran", () => {
  const fire = (h: ReturnType<typeof harness>, occurredAt: Date) =>
    handleTriggerFiring({
      deps: h.deps,
      automationStore: h.automationStore,
      qualifiedEventId: EVENT,
      triggerPayload: {},
      actor: SYSTEM_ACTOR,
      contextKey: "sys",
      occurredAt,
    });

  it("starts nothing when it is old, and does when it is not", async () => {
    const h = harness({ actions: [{ action: "test.record", config: { value: "x" } }] });
    expect(await fire(h, new Date(Date.now() - 30 * 24 * HOUR))).toBe("stale");
    expect(h.calls()).toEqual([]);
    expect(await fire(h, new Date(Date.now() - 10 * 60_000))).toBeUndefined();
    expect(h.calls()).toEqual(["x"]);
  });

  it("ends a run that waited for it, and a new event still continues one", async () => {
    const waiting = [
      { wait_for_trigger: { event: EVENT } },
      { action: "test.record", config: { value: "after" } },
    ];
    const late = harness({ actions: waiting });
    const run = await late.start();
    expect(run.status).toBe("waiting");
    await fire(late, new Date(Date.now() - 2 * HOUR));
    expect(late.runs.runs.get(run.runId)!.status).toBe("failed");
    expect(late.calls()).toEqual([]);

    const fresh = harness({ actions: waiting });
    const old = await fresh.start();
    // The run may be weeks old: what counts is the event.
    later(20 * 24 * HOUR);
    await fire(fresh, new Date());
    expect(fresh.runs.runs.get(old.runId)!.status).toBe("success");
  });

  it("an old entity change starts nothing", async () => {
    const h = harness({ actions: [{ action: "test.record", config: { value: "x" } }] });
    const changed: EntityChanged = {
      kind: "test",
      id: "sys",
      prev: null,
      next: {},
      delta: {},
      changedFields: [],
      actor: SYSTEM_ACTOR,
      occurredAt: new Date(Date.now() - 5 * HOUR).toISOString(),
    };
    expect(
      await handleDispatchJob({
        deps: h.deps,
        automationStore: h.automationStore,
        changeDerivers: { payload: () => {} } as never,
        job: { reason: "trigger", automationId: "auto-1", triggerId: EVENT, ref: "test:sys", changed },
      }),
    ).toBe("stale");
    expect(h.calls()).toEqual([]);
  });
});

describe("a dwell that ran out while no instance ran", () => {
  const arm = async ({ health }: { health?: () => string }) => {
    const h = harness({
      actions: [{ action: "test.record", config: { value: "down" } }],
      trigger: { id: "t", event: EVENT, for: { seconds: 60 } },
      health,
    });
    await armDwell({
      deps: h.deps,
      automation: h.automation,
      trigger: h.automation.definition.triggers[0]!,
      triggerId: "t",
      eventId: EVENT,
      contextKey: "sys",
      triggerPayload: {},
      actor: SYSTEM_ACTOR,
    } as never);
    const worker = createDwellQueueWorker({
      deps: h.deps,
      automationStore: h.automationStore,
      logger: h.deps.logger,
    });
    const [dwell] = await h.deps.dwellStore.sweepExpired(new Date(Date.now() + HOUR));
    const data = { dwellId: dwell!.id };
    return {
      ...h,
      run: () => worker.handler({ data, job: { id: "j", data, timestamp: new Date(), dueAt: new Date() } }),
    };
  };

  it("fires when what it waited on is true now: that is current news", async () => {
    const h = await arm({ health: () => "unhealthy" });
    later(3 * 24 * HOUR);
    await h.run();
    expect(h.calls()).toEqual(["down"]);
  });

  it("does not when nothing can confirm it", async () => {
    const h = await arm({});
    later(3 * 24 * HOUR);
    expect(await h.run()).toBe("stale");
    expect(h.calls()).toEqual([]);
  });
});
