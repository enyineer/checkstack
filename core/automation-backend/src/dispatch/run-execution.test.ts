/**
 * How runs are executed when things overlap or fail: events during a run,
 * cancels, waits that end early, steps that throw, processes that die.
 */
import { describe, expect, it } from "bun:test";
import { SYSTEM_ACTOR, Versioned } from "@checkstack/common";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { defineAction, type ActionResult } from "@checkstack/automation-backend-api";
import { z } from "zod";
import type { AutomationStore } from "../automation-store";
import { createActionRegistry } from "../action-registry";
import { buildDefinitionFor } from "../migration/from-webhook-subscriptions";
import { createDelayQueueWorker, createStepRetryQueueWorker } from "./delay-queue";
import {
  DELAY_QUEUE_NAME,
  dispatchTrigger,
  resumeRun,
  STEP_RETRY_QUEUE_NAME,
} from "./engine";
import { newExecution, withHeartbeat } from "./execution";
import { startStalledSweeper } from "./stalled-sweeper";
import {
  makeDispatchDeps,
  makeFailingAction,
  makeRecordingAction,
  runStateSnapshot,
  testPlugin,
} from "./test-fixtures";
import { handleTriggerFiring } from "./trigger-subscriber";
import type { LoadedAutomation } from "./types";

const EVENT = "test.event";
const record = (value: string, extra: Record<string, unknown> = {}) => ({
  id: "recorded",
  action: "test.record",
  config: { value },
  ...extra,
});
const gate = (name: string) => ({ action: "test.gate", config: { name } });

/** Everything one test needs: the engine, its queues and a store of one automation. */
function setup({
  actions: steps,
  mode = "single",
  conditions = [],
  trigger = {},
  maxRuns = 10,
  results = [],
}: {
  actions: unknown[];
  mode?: string;
  conditions?: unknown[];
  /** More fields of the trigger (`filter`, `for`, ...). */
  trigger?: Record<string, unknown>;
  maxRuns?: number;
  /** What `test.flaky` returns, call by call; then it succeeds. */
  results?: Array<ActionResult<never>>;
}) {
  const actions = createActionRegistry();
  const recorder = makeRecordingAction({ produces: true });
  actions.register(recorder.definition, testPlugin);
  actions.register(makeFailingAction(), testPlugin);
  const entered: string[] = [];
  const waiting = new Map<string, () => void>();
  const nameConfig = () =>
    new Versioned({
      version: 1,
      schema: z.object({ name: z.string().max(100).describe("Name") }),
    });
  actions.register(
    defineAction({
      id: "gate",
      label: "Gate",
      category: "Test",
      config: nameConfig(),
      execute: async ({ config }) => {
        entered.push(config.name);
        await new Promise<void>((resolve) => waiting.set(config.name, resolve));
        return { ok: true };
      },
    }),
    testPlugin,
  );
  let flakyCalls = 0;
  actions.register(
    defineAction({
      id: "flaky",
      label: "Flaky",
      category: "Test",
      config: nameConfig(),
      execute: async () => results[flakyCalls++] ?? { ok: true },
    }),
    testPlugin,
  );
  const takeGate = (name: string) => {
    const finish = waiting.get(name);
    if (!finish) throw new Error(`gate ${name} does not execute`);
    waiting.delete(name);
    return finish;
  };
  const made = makeDispatchDeps({ actions, withConcurrencyLock: true });
  const { deps, queue } = made;
  const automation: LoadedAutomation = {
    id: "auto-1",
    name: "Test",
    status: "enabled",
    runAs: "app-test",
    definition: AutomationDefinitionSchema.parse({
      name: "Test",
      triggers: [{ ...trigger, event: EVENT }],
      conditions,
      actions: steps,
      mode,
      max_runs: maxRuns,
    }),
  };
  const store = {
    getById: async () => automation,
    findEnabledByTriggerEvent: async (event: string) =>
      event === EVENT ? [automation] : [],
    listEnabled: async () => [automation],
  } as unknown as AutomationStore;
  const workerArgs = { deps, automationStore: store, logger: deps.logger };
  const workers = new Map([
    [DELAY_QUEUE_NAME, createDelayQueueWorker(workerArgs)],
    [STEP_RETRY_QUEUE_NAME, createStepRetryQueueWorker(workerArgs)],
  ]);
  return {
    ...made,
    automation,
    calls: recorder.calls,
    entered,
    flakyCalls: () => flakyCalls,
    /** The function that ends the gate step that executes now. */
    takeGate,
    open: async (name: string) => {
      await until(() => waiting.has(name));
      takeGate(name)();
    },
    fire: (event = EVENT, deliveryId?: string) =>
      handleTriggerFiring({
        deps,
        automationStore: store,
        qualifiedEventId: event,
        triggerPayload: { seconds: 5, items: ["a", "b"] },
        actor: SYSTEM_ACTOR,
        contextKey: null,
        deliveryId,
      }),
    /** Deliver the oldest job of a queue. */
    pop: async (name: string = DELAY_QUEUE_NAME) => {
      const index = queue.jobs.findIndex((job) => job.queue === name);
      const [job] = queue.jobs.splice(index, 1);
      if (index === -1 || !job) throw new Error(`no job in ${name}`);
      const worker = workers.get(name);
      const run = () =>
        worker?.handler({
          data: job.data as { runId: string; waitLockId: string },
          job: { id: "job", attempts: 0, dueAt: new Date() } as never,
        } as never);
      return { run };
    },
    sweep: (staleAfterMs?: number) => {
      const sweeper = startStalledSweeper({ ...workerArgs, staleAfterMs });
      sweeper.stop();
      return sweeper.sweep();
    },
    statuses: () => [...made.runs.runs.values()].map((run) => run.status),
    values: () => recorder.calls.map((call) => call.value),
  };
}

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !condition(); i += 1) await Bun.sleep(1);
  if (!condition()) throw new Error("condition not reached");
}

const pastHeartbeat = () => new Date(Date.now() - 10 * 60_000);

describe("concurrency modes while a run executes", () => {
  it("single: ignores the event, and holds no lock for it", async () => {
    const t = setup({ actions: [gate("a"), record("done")] });
    const first = t.fire();
    await until(() => t.entered.length === 1);
    await t.fire();
    expect(t.runs.runs.size).toBe(1);
    await t.open("a");
    await first;
    expect(t.statuses()).toEqual(["success"]);
  });

  it("parallel: executes both at the same time, up to max_runs", async () => {
    const t = setup({ actions: [gate("a")], mode: "parallel", maxRuns: 2 });
    const first = t.fire();
    await until(() => t.entered.length === 1);
    const finishFirst = t.takeGate("a");
    const second = t.fire();
    await until(() => t.entered.length === 2);
    await t.fire();
    expect(t.statuses()).toEqual(["running", "running"]);
    finishFirst();
    await t.open("a");
    await Promise.all([first, second]);
    expect(t.statuses()).toEqual(["success", "success"]);
  });

  it("restart: cancels the executing run, which stops before its next step", async () => {
    const t = setup({ actions: [gate("a"), record("done")], mode: "restart" });
    const old = t.fire();
    await until(() => t.entered.length === 1);
    const finishOld = t.takeGate("a");
    const next = t.fire();
    await until(() => t.entered.length === 2);
    expect(t.statuses()).toEqual(["cancelled", "running"]);
    finishOld();
    await old;
    expect(t.values()).toEqual([]);
    await t.open("a");
    await next;
    expect(t.values()).toEqual(["done"]);
    expect(t.statuses()).toEqual(["cancelled", "success"]);
  });
});

describe("cancel while a step executes", () => {
  it.each([
    ["at the top", [gate("a"), { delay: { seconds: 60 } }, record("after")]],
    [
      "in a repeat",
      [{ repeat: { count: 3, sequence: [gate("a"), record("after")] } }],
    ],
    [
      "in parallel branches",
      [{ parallel: [{ sequence: [gate("a"), record("after")] }] }, record("after")],
    ],
    [
      "in a choose, with continue_on_error",
      [
        {
          choose: [{ when: "true", sequence: [gate("a"), record("after")] }],
          continue_on_error: true,
        },
        record("after"),
      ],
    ],
  ])("%s: nothing after the step happens and it stays canceled", async (_, actions) => {
    const t = setup({ actions });
    const walk = t.fire();
    await until(() => t.entered.length === 1);
    expect(await t.deps.runStore.cancelActiveRuns("auto-1", "stop")).toHaveLength(1);
    await t.open("a");
    await walk;
    expect(t.values()).toEqual([]);
    expect(t.statuses()).toEqual(["cancelled"]);
    expect(t.runs.waitLocks.size).toBe(0);
    expect(t.state.states.size).toBe(0);
  });
});

describe("one execution at a time", () => {
  it("renews the lease while a step works, so the sweeper leaves it alone", async () => {
    const t = setup({ actions: [record("x")] });
    const runId = await t.deps.runStore.createRun({
      automationId: "auto-1",
      triggerId: "t",
      triggerEventId: EVENT,
      triggerPayload: {},
      contextKey: null,
      initialState: { owner: "me", scopeSnapshot: {} },
    });
    const execution = { ...newExecution({ rootScope: {} }), owner: "me" };
    await withHeartbeat({
      ctx: { deps: t.deps, run: { runId }, execution } as never,
      intervalMs: 5,
      run: async () => {
        await Bun.sleep(80);
        await t.sweep(50);
      },
    });
    expect(t.values()).toEqual([]);
    expect(t.state.states.get(runId)?.owner).toBe("me");
  });

  it("an execution that was taken over stops before its next step", async () => {
    const t = setup({ actions: [gate("slow"), record("after")] });
    const walk = t.fire();
    await until(() => t.entered.length === 1);
    const finishFirst = t.takeGate("slow");
    const state = t.state.states.get("run-1");
    if (!state) throw new Error("no state");
    state.lastHeartbeatAt = pastHeartbeat();
    const takeover = t.sweep();
    await until(() => t.entered.length === 2);
    finishFirst();
    await walk;
    expect(t.values()).toEqual([]);
    expect(t.statuses()).toEqual(["running"]);
    await t.open("slow");
    await takeover;
    expect(t.values()).toEqual(["after"]);
    expect(t.statuses()).toEqual(["success"]);
  });

  it("a run whose process died before it stored anything ends", async () => {
    const t = setup({ actions: [record("x")] });
    const runId = await t.deps.runStore.createRun({
      automationId: "auto-1",
      triggerId: "t",
      triggerEventId: EVENT,
      triggerPayload: {},
      contextKey: null,
    });
    const run = t.runs.runs.get(runId);
    if (run) run.startedAt = pastHeartbeat();
    await t.sweep();
    expect(t.statuses()).toEqual(["failed"]);
  });
});

describe("an automation converted from a webhook subscription", () => {
  it("delivers events that overlap, also while an earlier delivery is repeated", async () => {
    const built = buildDefinitionFor({
      id: "sub-1",
      name: "Post incidents",
      providerId: "integration-webhook.webhook",
      providerConfig: { url: "https://hooks.example.com/x", method: "POST" },
      eventId: EVENT,
      enabled: true,
    });
    if (!built.ok) throw new Error(built.reason);
    const { mode, max_runs: maxRuns } = built.definition;
    const t = setup({
      actions: [{ action: "test.flaky", config: { name: "send" } }],
      mode,
      maxRuns,
      results: [{ ok: false, error: "busy", retryAfterMs: 30_000 }],
    });
    await t.fire(EVENT, "delivery-1");
    expect(t.statuses()).toEqual(["waiting"]);
    await t.fire(EVENT, "delivery-2");
    expect(t.statuses()).toEqual(["waiting", "success"]);
    await (await t.pop(STEP_RETRY_QUEUE_NAME)).run();
    expect(t.statuses()).toEqual(["success", "success"]);
    expect(t.flakyCalls()).toBe(3);
  });
});

describe("steps that cannot be evaluated", () => {
  const broken = { repeat: { for_each: "trigger.payload.seconds", sequence: [record("x")] } };

  it("renders a templated delay as documented, and as a bare expression", async () => {
    for (const template of ["{{ trigger.payload.seconds }}", "trigger.payload.seconds", "5"]) {
      const t = setup({ actions: [{ delay: { template } }, record("after")] });
      await t.fire();
      expect(t.queue.jobs[0]?.startDelay).toBe(5);
      await (await t.pop()).run();
      expect(t.values()).toEqual(["after"]);
    }
  });

  it("fails the run for a delay that gives no duration", async () => {
    const t = setup({ actions: [{ delay: { template: "{{ trigger.payload.nope }}" } }] });
    await t.fire();
    expect(t.statuses()).toEqual(["failed"]);
  });

  it("a filter that throws fails the step, and continue_on_error goes on", async () => {
    const throwing = {
      delay: { template: "{{ trigger.payload.seconds | no_such_filter }}" },
    };
    const failing = setup({ actions: [throwing, record("after")] });
    await failing.fire();
    expect(failing.statuses()).toEqual(["failed"]);
    expect([...failing.runs.runs.values()][0]?.errorMessage).toContain("no_such_filter");

    const going = setup({
      actions: [{ ...throwing, continue_on_error: true }, record("after")],
    });
    await going.fire();
    expect(going.statuses()).toEqual(["success"]);
    expect(going.values()).toEqual(["after"]);
    expect(going.runs.steps[0]?.status).toBe("failed");
  });

  it("fails the run for a list that is none", async () => {
    const t = setup({ actions: [broken] });
    await t.fire();
    expect(t.statuses()).toEqual(["failed"]);
  });

  it("records a failed run when a condition of the automation cannot be evaluated", async () => {
    const t = setup({
      actions: [record("x")],
      conditions: [{ time: { after: "09:00", timezone: "Berlin" } }],
    });
    await t.fire(EVENT, "delivery-1");
    await t.fire(EVENT, "delivery-1");
    expect(t.statuses()).toEqual(["failed"]);
    expect([...t.runs.runs.values()][0]?.errorMessage).toContain(
      "Condition 1 could not be evaluated",
    );
    expect(t.values()).toEqual([]);
  });

  it("records a failed run when the filter of the trigger cannot be evaluated", async () => {
    for (const more of [{}, { for: { minutes: 5 } }, { window: { count: 1, minutes: 5 } }]) {
      const t = setup({
        actions: [record("x")],
        trigger: { ...more, filter: "trigger.payload.seconds | no_such_filter" },
      });
      await t.fire(EVENT, "delivery-1");
      await t.fire(EVENT, "delivery-1");
      expect(t.statuses()).toEqual(["failed"]);
      const message = [...t.runs.runs.values()][0]?.errorMessage;
      expect(message).toContain("The filter of the trigger could not be evaluated");
      expect(message).toContain("no_such_filter");
      expect(t.values()).toEqual([]);
    }
  });

  it("a filter that is not met leaves no run", async () => {
    const t = setup({ actions: [record("x")], trigger: { filter: "trigger.payload.seconds > 9" } });
    await t.fire(EVENT, "delivery-1");
    expect(t.statuses()).toEqual([]);
  });
});

describe("waits", () => {
  it("continue in the else branch of a choose", async () => {
    const t = setup({
      actions: [
        {
          choose: [{ when: "false", sequence: [record("no")] }],
          else: [{ delay: { seconds: 5 } }, record("in-else")],
        },
        record("after"),
      ],
    });
    await t.fire();
    await (await t.pop()).run();
    expect(t.values()).toEqual(["in-else", "after"]);
    expect(t.statuses()).toEqual(["success"]);
  });

  it("parallel branches whose delays end at the same time both continue", async () => {
    const branch = (name: string) => ({
      sequence: [{ delay: { seconds: 5 } }, gate(name), record(name)],
    });
    const t = setup({ actions: [{ parallel: [branch("a"), branch("b")] }, record("after")] });
    await t.fire();
    const jobs = [await t.pop(), await t.pop()];
    const running = jobs.map(({ run }) => run());
    await t.open("a");
    await t.open("b");
    await Promise.all(running);
    expect(t.values()).toEqual(["a", "b", "after"]);
    expect(t.statuses()).toEqual(["success"]);
  });

  it("a delay that ends while a sibling branch still executes is not lost", async () => {
    const t = setup({
      actions: [
        { parallel: [{ sequence: [{ delay: { seconds: 5 } }, record("delayed")] }, gate("slow")] },
        record("after"),
      ],
    });
    const walk = t.fire();
    await until(() => t.entered.length === 1 && t.queue.jobs.length === 1);
    await (await t.pop()).run();
    expect(t.values()).toEqual([]);
    await t.open("slow");
    await walk;
    expect(t.values()).toEqual(["delayed", "after"]);
    expect(t.statuses()).toEqual(["success"]);
  });

  it("an event that arrives before the run is stored as waiting continues it", async () => {
    const t = setup({
      actions: [{ wait_for_trigger: { event: "test.answer" } }, record("answered")],
    });
    const createWaitLock = t.deps.runStore.createWaitLock.bind(t.deps.runStore);
    t.deps.runStore.createWaitLock = async (input) => {
      const id = await createWaitLock(input);
      await t.fire("test.answer");
      return id;
    };
    await t.fire();
    expect(t.values()).toEqual(["answered"]);
    expect(t.statuses()).toEqual(["success"]);
  });

  it("a wake that fails leaves the wait, for the next try and for the sweeper", async () => {
    for (const again of ["retry", "sweep"] as const) {
      const t = setup({ actions: [{ delay: { seconds: 5 } }, record("after")] });
      await t.fire();
      const resolve = t.deps.resolveRunAsAccess;
      t.deps.resolveRunAsAccess = async () => {
        throw new Error("auth down");
      };
      const job = await t.pop();
      await expect(Promise.resolve(job.run())).rejects.toThrow("auth down");
      expect(t.statuses()).toEqual(["waiting"]);
      expect(t.runs.waitLocks.size).toBe(1);
      t.deps.resolveRunAsAccess = resolve;
      await (again === "retry" ? job.run() : t.sweep());
      expect(t.values()).toEqual(["after"]);
      expect(t.statuses()).toEqual(["success"]);
    }
  });

  it("a waiting run that lost its wait is continued by the sweeper", async () => {
    const t = setup({ actions: [{ delay: { seconds: 5 } }, record("after")] });
    await t.fire();
    t.runs.waitLocks.clear();
    const state = t.state.states.get("run-1");
    if (state) state.lastHeartbeatAt = pastHeartbeat();
    await t.sweep();
    expect(t.values()).toEqual(["after"]);
    expect(t.statuses()).toEqual(["success"]);
  });

  it("a run that died after arming its wait goes back to waiting, and repeats nothing", async () => {
    const t = setup({
      actions: [record("before"), { delay: { seconds: 5 } }, record("after")],
    });
    await t.fire();
    const run = t.runs.runs.get("run-1");
    if (run) run.status = "running";
    t.state.states.set(
      "run-1",
      runStateSnapshot({ owner: "dead", lastActionPath: "actions[0]", lastHeartbeatAt: pastHeartbeat() }),
    );
    await t.sweep();
    expect(t.statuses()).toEqual(["waiting"]);
    await (await t.pop()).run();
    expect(t.values()).toEqual(["before", "after"]);
  });

  it("a canceled run is not continued by its late wake", async () => {
    const t = setup({ actions: [{ delay: { seconds: 5 } }, record("after")] });
    await t.fire();
    await t.deps.runStore.cancelActiveRuns("auto-1", "stop");
    expect(
      await resumeRun(t.deps, {
        runId: "run-1",
        automation: t.automation,
        waitedAtPath: "actions[0]",
      }),
    ).toEqual({ status: "cancelled" });
    expect(t.values()).toEqual([]);
  });
});

describe("repeat with a wait inside", () => {
  it("records a stop without an error after a wait as a success", async () => {
    const t = setup({
      actions: [
        {
          repeat: {
            count: 3,
            sequence: [
              { delay: { seconds: 5 } },
              { stop: { reason: "enough", error: false } },
            ],
          },
        },
        record("after"),
      ],
    });
    await t.fire();
    while (t.queue.jobs.length > 0) await (await t.pop()).run();
    expect(t.statuses()).toEqual(["success"]);
    const repeat = t.runs.steps.find((step) => step.actionKind === "repeat");
    expect(repeat?.status).toBe("success");
    expect(t.values()).toEqual([]);
  });

  it("checks `until` after an iteration that waited", async () => {
    const t = setup({
      actions: [
        {
          repeat: {
            until: "repeat.index >= 1",
            max_iterations: 6,
            sequence: [record("round"), { delay: { seconds: 5 } }],
          },
        },
        record("after"),
      ],
    });
    await t.fire();
    while (t.queue.jobs.length > 0) await (await t.pop()).run();
    expect(t.values()).toEqual(["round", "round", "after"]);
  });

  it("keeps what the iteration set before the wait, in nested loops too", async () => {
    const seen =
      "{{ variables.x }}|{{ artifacts.p.recorded.recorded }}|{{ repeat.item }}";
    const t = setup({
      actions: [
        {
          repeat: {
            for_each: "trigger.payload.items",
            sequence: [
              { variables: { x: "x-{{ repeat.item }}" } },
              record("made-{{ repeat.item }}", { id: "p" }),
              { repeat: { count: 1, sequence: [{ variables: { y: "inner" } }, { delay: { seconds: 5 } }, record("{{ variables.x }}-{{ variables.y }}")] } },
              record(seen),
            ],
          },
        },
      ],
    });
    await t.fire();
    while (t.queue.jobs.length > 0) await (await t.pop()).run();
    expect(t.statuses()).toEqual(["success"]);
    expect(t.values()).toEqual([
      "made-a",
      "x-a-inner",
      "x-a|made-a|a",
      "made-b",
      "x-b-inner",
      "x-b|made-b|b",
    ]);
  });
});

describe("a step that fails for now", () => {
  const flaky = { action: "test.flaky", config: { name: "f" } };
  const later = (retryAfterMs: number) => ({ ok: false as const, error: "503", retryAfterMs });

  it("runs again after the time it asked for, and the run goes on", async () => {
    const t = setup({ actions: [flaky, record("after")], results: [later(30_000)] });
    await t.fire();
    expect(t.statuses()).toEqual(["waiting"]);
    expect(t.runs.steps[0]).toMatchObject({ status: "waiting", errorMessage: "503" });
    expect(t.queue.jobs[0]).toMatchObject({ queue: STEP_RETRY_QUEUE_NAME, startDelay: 30 });
    await (await t.pop(STEP_RETRY_QUEUE_NAME)).run();
    expect(t.flakyCalls()).toBe(2);
    expect(t.values()).toEqual(["after"]);
    expect(t.statuses()).toEqual(["success"]);
    expect(t.runs.steps.filter((step) => step.providerActionId === "test.flaky")).toMatchObject([
      { status: "success", attempts: 2 },
    ]);
  });

  it("in a repeat, runs the same iteration's step again", async () => {
    const t = setup({
      actions: [{ repeat: { count: 2, sequence: [flaky, record("{{ repeat.index }}")] } }],
      results: [{ ok: true }, later(1000)],
    });
    await t.fire();
    await (await t.pop(STEP_RETRY_QUEUE_NAME)).run();
    expect(t.flakyCalls()).toBe(3);
    expect(t.values()).toEqual(["0", "1"]);
  });

  it("gives up after 3 more tries", async () => {
    const t = setup({ actions: [flaky], results: Array.from({ length: 9 }, () => later(1000)) });
    await t.fire();
    while (t.queue.jobs.length > 0) await (await t.pop(STEP_RETRY_QUEUE_NAME)).run();
    expect(t.flakyCalls()).toBe(4);
    expect(t.statuses()).toEqual(["failed"]);
  });

  it.each([
    ["it says a retry cannot help", { ok: false as const, error: { message: "no", retryable: false }, retryAfterMs: 1000 }],
    ["it would have to wait for hours", later(5 * 3_600_000)],
  ])("fails at once when %s", async (_, result) => {
    const t = setup({ actions: [flaky], results: [result] });
    await t.fire();
    expect(t.statuses()).toEqual(["failed"]);
    expect(t.queue.jobs).toEqual([]);
  });

  it("find_artifact: an access lookup that fails is tried again, not 'nothing found'", async () => {
    const t = setup({
      actions: [{ find_artifact: { type: "test.recorded", from: "any" }, id: "f" }, record("after")],
    });
    let calls = 0;
    t.deps.artifactReadScopeFor = async () => {
      calls += 1;
      if (calls === 1) throw new Error("auth down");
      return { kind: "all", except: [] };
    };
    await t.fire();
    expect(t.values()).toEqual([]);
    expect(t.statuses()).toEqual(["waiting"]);
    await (await t.pop(STEP_RETRY_QUEUE_NAME)).run();
    expect(calls).toBe(2);
    expect(t.values()).toEqual(["after"]);
    expect(t.statuses()).toEqual(["success"]);
  });
});

it("the run and its state exist together, before the first step", async () => {
  const t = setup({ actions: [gate("a")] });
  const walk = dispatchTrigger(t.deps, {
    automation: t.automation,
    triggerId: "t",
    triggerEventId: EVENT,
    payload: {},
    contextKey: null,
  });
  await until(() => t.entered.length === 1);
  expect(t.state.states.get("run-1")?.owner).toBeString();
  await t.open("a");
  await walk;
});
