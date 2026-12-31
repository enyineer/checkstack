/**
 * The time triggers: schedules that follow the enabled automations, and ticks
 * that any instance can handle.
 */
import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { testPluginMetadata } from "@checkstack/common";
import type {
  RecurringJobDetails,
  ScheduleRecurringOptions,
} from "@checkstack/queue-api";
import {
  BUILTIN_TRIGGER_QUEUE,
  createTimeTriggerScheduler,
  parseTimeTriggerJobId,
  runTimeTriggerTick,
  nameTimeSchedules,
  timeTriggerJobId,
  type BuiltinTriggerTickPayload,
  type TimeTriggerAutomation,
} from "./builtin-triggers";

const logger = createMockLogger();
const pluginMetadata = testPluginMetadata({ pluginId: "automation" });

/** The recurring half of a queue, counting what changes. */
function fakeQueue() {
  const jobs = new Map<string, RecurringJobDetails<BuiltinTriggerTickPayload>>();
  const writes: string[] = [];
  return {
    jobs,
    writes,
    queue: {
      scheduleRecurring: async ({
        data,
        options,
      }: {
        data: BuiltinTriggerTickPayload;
        options: ScheduleRecurringOptions;
      }) => {
        const { jobId } = options;
        if (options.cronPattern === "broken") throw new Error("invalid pattern");
        writes.push(`+${jobId}`);
        jobs.set(
          jobId,
          options.cronPattern === undefined
            ? { jobId, data, intervalSeconds: options.intervalSeconds }
            : {
                jobId,
                data,
                cronPattern: options.cronPattern,
                timezone: options.timezone,
              },
        );
        return jobId;
      },
      cancelRecurring: async ({ jobId }: { jobId: string }) => {
        writes.push(`-${jobId}`);
        jobs.delete(jobId);
      },
      listRecurringJobs: async () => [...jobs.keys()],
      getRecurringJobDetails: async ({ jobId }: { jobId: string }) =>
        jobs.get(jobId),
    },
  };
}

const automation = (
  id: string,
  ...triggers: TimeTriggerAutomation["definition"]["triggers"]
): TimeTriggerAutomation => ({ id, definition: { triggers } });
const cron = (id: string, cronPattern: string) => ({
  id,
  event: "automation.cron",
  config: { cronPattern },
});
const interval = (id: string, intervalSeconds: number) => ({
  id,
  event: "automation.interval",
  config: { intervalSeconds },
});

function harness(initial: TimeTriggerAutomation[]) {
  const state = { automations: initial };
  const fake = fakeQueue();
  const scheduler = createTimeTriggerScheduler({
    queue: fake.queue,
    pluginMetadata,
    listEnabled: async () => state.automations,
    triggerIdOf: (trigger) => trigger.id ?? "derived",
    logger,
  });
  return { state, scheduler, ...fake };
}

describe("time trigger schedules", () => {
  it("creates one schedule per time trigger of an enabled automation", async () => {
    const h = harness([
      automation("a", cron("nightly", "0 3 * * *"), { event: "incident.created" }),
      automation("b", interval("poll", 30)),
    ]);
    await h.scheduler.reconcileAll();
    expect(h.jobs.get("builtin:cron:a:nightly")).toMatchObject({
      cronPattern: "0 3 * * *",
      data: { jobId: "builtin:cron:a:nightly" },
    });
    expect(h.jobs.get("builtin:interval:b:poll")).toMatchObject({
      intervalSeconds: 30,
    });
    expect(h.jobs.size).toBe(2);
  });

  it("changes nothing when nothing changed, so a due run is never disturbed", async () => {
    const h = harness([automation("a", cron("n", "0 3 * * *"), interval("i", 5))]);
    await h.scheduler.reconcileAll();
    h.writes.length = 0;
    await h.scheduler.reconcileAll();
    await h.scheduler.reconcile({ automationId: "a" });
    expect(h.writes).toEqual([]);
  });

  it("keeps a cron trigger on the server's clock", async () => {
    const h = harness([automation("a", cron("n", "0 3 * * *"))]);
    await h.scheduler.reconcileAll();
    expect(h.jobs.get("builtin:cron:a:n")?.timezone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  });

  it("brings back a schedule somebody canceled", async () => {
    const h = harness([automation("a", cron("n", "0 3 * * *"))]);
    await h.scheduler.reconcileAll();
    h.jobs.clear();
    await h.scheduler.reconcileAll();
    expect([...h.jobs.keys()]).toEqual(["builtin:cron:a:n"]);
  });

  it("follows a change of one automation and leaves the others alone", async () => {
    const h = harness([
      automation("a", cron("n", "0 3 * * *")),
      automation("b", cron("n", "0 4 * * *")),
    ]);
    await h.scheduler.reconcileAll();
    h.jobs.set("something-else", { jobId: "something-else", data: { jobId: "x" }, intervalSeconds: 1 });
    h.state.automations = [automation("a", cron("n", "0 5 * * *"))];
    await h.scheduler.reconcile({ automationId: "a" });
    expect(h.jobs.get("builtin:cron:a:n")?.cronPattern).toBe("0 5 * * *");
    expect(h.jobs.has("builtin:cron:b:n")).toBe(true);
    // Disabled or deleted: no longer listed.
    await h.scheduler.reconcile({ automationId: "b" });
    expect(h.jobs.has("builtin:cron:b:n")).toBe(false);
    expect(h.jobs.has("something-else")).toBe(true);
  });

  it("one broken trigger does not stop the others", async () => {
    const h = harness([
      automation("a", cron("bad", "broken"), { ...cron("empty", ""), config: {} }),
      automation("b", cron("good", "0 3 * * *")),
    ]);
    await h.scheduler.reconcileAll();
    expect([...h.jobs.keys()]).toEqual(["builtin:cron:b:good"]);
  });
});

describe("time trigger ticks", () => {
  const run = async ({ jobId, wanted }: { jobId: string; wanted: boolean }) => {
    const fired: unknown[] = [];
    const canceled: string[] = [];
    await runTimeTriggerTick({
      jobId,
      now: new Date("2026-01-01T03:00:00Z"),
      pluginMetadata,
      fire: async (args) => {
        fired.push(args);
        return wanted;
      },
      cancel: async (args) => {
        canceled.push(args.jobId);
      },
      logger,
    });
    return { fired, canceled };
  };

  it("fires the one automation the schedule names", async () => {
    const { fired, canceled } = await run({
      jobId: "builtin:cron:auto-1:every:day",
      wanted: true,
    });
    expect(fired).toEqual([
      {
        automationId: "auto-1",
        triggerId: "every:day",
        qualifiedEventId: "automation.cron",
        triggerPayload: { firedAt: "2026-01-01T03:00:00.000Z" },
      },
    ]);
    expect(canceled).toEqual([]);
  });

  it("cancels a schedule whose automation is gone, and one it cannot read", async () => {
    const gone = await run({ jobId: "builtin:interval:a:t", wanted: false });
    expect(gone.canceled).toEqual(["builtin:interval:a:t"]);
    const unknown = await run({ jobId: "nonsense", wanted: true });
    expect(unknown.fired).toEqual([]);
    expect(unknown.canceled).toEqual(["nonsense"]);
  });

  it("keeps the persisted names", () => {
    expect(BUILTIN_TRIGGER_QUEUE).toBe("automation-builtin-triggers");
    const key = { kind: "cron", automationId: "a", triggerId: "t" } as const;
    expect(timeTriggerJobId(key)).toBe("builtin:cron:a:t");
    expect(parseTimeTriggerJobId({ jobId: "builtin:cron:a:t" })).toEqual(key);
  });
});

describe("nameTimeSchedules", () => {
  it("names the automation a schedule starts, and leaves out one that is gone", () => {
    const known = timeTriggerJobId({ kind: "cron", automationId: "a1", triggerId: "nightly" });
    const gone = timeTriggerJobId({ kind: "interval", automationId: "a2", triggerId: "tick" });
    expect([
      ...nameTimeSchedules({
        scheduleIds: [known, gone, "foreign"],
        automations: [{ id: "a1", name: "Nightly report" }],
      }),
    ]).toEqual([[known, "Nightly report"]]);
  });
});
