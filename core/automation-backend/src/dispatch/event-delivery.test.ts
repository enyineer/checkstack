/**
 * An event must reach every automation it is for, once, even when something it
 * needs cannot be read right now: a failed read is thrown, so the delivery is
 * repeated, and what was done already is not done twice.
 */
import { describe, expect, it, setSystemTime, afterEach } from "bun:test";
import { z } from "zod";
import {
  AutomationDefinitionSchema,
  type EntityChanged,
} from "@checkstack/automation-common";
import {
  SYSTEM_ACTOR,
  entityKind,
  testPluginMetadata,
} from "@checkstack/common";
import {
  defineEntityTrigger,
  defineEntityType,
  deriveEntityTriggerEvents,
  entityTriggerPayload,
  toTriggerDefinition,
} from "@checkstack/automation-backend-api";

import { createActionRegistry } from "../action-registry";
import { createChangeDeriverRegistry } from "../entity/change-derivers";
import { handleTargetMembershipChanged } from "../outcomes/membership";
import { createTriggerRegistry } from "../trigger-registry";
import { fireDwell } from "./dwell";
import {
  HEALTH_OUTCOME_ID,
  healthChange,
  makeOutcomeHarness,
  outcomeAutomation,
  storeOf,
} from "./outcome-test-fixtures";
import { routeEntityChange } from "./stage1-router";
import { handleDispatchJob } from "./stage2-dispatch";
import { startStalledSweeper } from "./stalled-sweeper";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import { handleTriggerFiring, startRunRespectingMode } from "./trigger-subscriber";
import type { LoadedAutomation } from "./types";

afterEach(() => {
  setSystemTime();
});

const systemEntity = defineEntityType({
  kind: entityKind("sys"),
  state: z.object({ status: z.string() }),
});
const isDown = ({ status }: { status: string }) =>
  status === "degraded" || status === "unhealthy";
const degraded = defineEntityTrigger({
  category: "Test",
  entity: systemEntity,
  id: "degraded",
  label: "Degraded",
  description: "A system got worse",
  payloadSchema: z.object({ systemId: z.string(), limit: z.number() }),
  toPayload: (changed) => ({ systemId: changed.id, limit: 300 }),
  contextKey: ({ payload }) => payload.systemId,
  when: (changed) => changed.next !== null && isDown(changed.next),
  stillHolds: ({ state }) => isDown(state),
});

/** Entity-driven automations with a `for:`, fed through Stage 1 and Stage 2. */
function setup(triggers: Array<Record<string, unknown>> = [{ for: { minutes: 5 } }]) {
  const registry = createTriggerRegistry();
  registry.register(
    toTriggerDefinition(degraded),
    testPluginMetadata({ pluginId: "win" }),
  );
  const changeDerivers = createChangeDeriverRegistry();
  changeDerivers.register({
    owner: { pluginId: "fake" },
    kind: "sys",
    derive: (changed) =>
      deriveEntityTriggerEvents({ pluginId: "win", triggers: [degraded], changed }),
    triggerPayloads: new Map([
      [
        "win.degraded",
        (changed: EntityChanged) => entityTriggerPayload({ trigger: degraded, changed }),
      ],
    ]),
  });
  const actions = createActionRegistry();
  const recorder = makeRecordingAction();
  actions.register(recorder.definition, testPlugin);
  const states: Record<string, { status: string }> = { s1: { status: "healthy" } };
  const made = makeDispatchDeps({
    actions,
    triggers: registry,
    entityResolverFor: (kind) => (kind === "sys" ? async () => states : undefined),
  });
  const automations = triggers.map(
    (trigger, index): LoadedAutomation => ({
      id: `auto-${index + 1}`,
      name: `Automation ${index + 1}`,
      status: "enabled",
      runAs: `app-${index + 1}`,
      definition: AutomationDefinitionSchema.parse({
        name: `Automation ${index + 1}`,
        triggers: [{ event: "win.degraded", ...trigger }],
        actions: [{ action: "test.record", config: { value: `run-${index + 1}` } }],
      }),
    }),
  );
  const store = storeOf(automations);
  const changeOf = (status: string): EntityChanged => {
    const prev = { ...(states.s1 ?? { status: "healthy" }) };
    states.s1 = { status };
    return {
      kind: "sys",
      id: "s1",
      prev,
      next: { status },
      delta: { status },
      changedFields: ["status"],
      actor: SYSTEM_ACTOR,
      occurredAt: new Date().toISOString(),
      changeId: crypto.randomUUID(),
    };
  };
  const args = { deps: made.deps, automationStore: store };
  const deliver = async (changed: EntityChanged) => {
    const jobs = await routeEntityChange({ ...args, changeDerivers, changed });
    for (const job of jobs) {
      await handleDispatchJob({
        ...args,
        changeDerivers,
        job,
        deliveryId: `${changed.changeId}:${job.reason === "trigger" ? job.automationId : ""}`,
      });
    }
  };
  return {
    ...made,
    store,
    states,
    changeOf,
    deliver,
    /** The system changes, and the change is delivered at once. */
    change: (status: string) => deliver(changeOf(status)),
    fire: async () => {
      const [dwell] = made.dwells.dwells.values();
      if (!dwell) throw new Error("no dwell");
      return fireDwell({ ...args, dwell, startRun: startRunRespectingMode });
    },
    sweep: () => {
      const sweeper = startStalledSweeper({ ...args, logger: made.deps.logger });
      sweeper.stop();
      return sweeper.sweep();
    },
    values: () => recorder.calls.map((call) => call.value),
  };
}

const armedAt = (t: ReturnType<typeof setup>) =>
  [...t.dwells.dwells.values()].map((dwell) => dwell.fireAt.getTime() - 5 * 60_000);
const at = (minute: number) => {
  const date = new Date(Date.UTC(2026, 0, 1, 12, minute));
  setSystemTime(date);
  return date.getTime();
};

describe("a trigger with a duration on an entity", () => {
  it("fires when the system got worse meanwhile", async () => {
    const t = setup();
    at(0);
    await t.change("degraded");
    at(2);
    await t.change("unhealthy");
    expect(armedAt(t)).toEqual([at(0)]);
    at(5);
    await t.fire();
    expect(t.values()).toEqual(["run-1"]);
    expect(t.dwells.dwells.size).toBe(0);
  });

  it("starts over after a recovery", async () => {
    const t = setup();
    at(0);
    await t.change("degraded");
    at(1);
    await t.change("healthy");
    expect(t.dwells.dwells.size).toBe(0);
    at(4);
    await t.change("degraded");
    expect(armedAt(t)).toEqual([at(4)]);
  });

  it("ends when nothing measures the system any more", async () => {
    const t = setup();
    at(0);
    await t.change("unhealthy");
    expect(t.dwells.dwells.size).toBe(1);
    at(1);
    await t.change("unknown");
    expect(t.dwells.dwells.size).toBe(0);
    expect(t.values()).toEqual([]);
  });

  it("does not count the time before a recovery that was delivered late", async () => {
    const t = setup();
    at(0);
    await t.change("degraded");
    at(1);
    const recovery = t.changeOf("healthy");
    at(4);
    const again = t.changeOf("degraded");
    await t.deliver(again);
    await t.deliver(recovery);
    expect(armedAt(t)).toEqual([at(4)]);
  });

  it("keeps nothing armed when the recovery was handled first", async () => {
    const t = setup();
    at(0);
    const down = t.changeOf("degraded");
    await t.change("healthy");
    await t.deliver(down);
    expect(t.dwells.dwells.size).toBe(0);
  });

  it("does not fire for a system that recovered, is not measured or is gone", async () => {
    for (const end of ["healthy", "unknown", undefined]) {
      const t = setup();
      await t.change("degraded");
      if (end) t.states.s1 = { status: end };
      else delete t.states.s1;
      await t.fire();
      expect(t.values()).toEqual([]);
      expect(t.dwells.dwells.size).toBe(0);
    }
  });

  it("evaluates a templated duration from the event", async () => {
    const t = setup([{ for: { template: "{{ trigger.payload.limit }}" } }]);
    at(0);
    await t.change("degraded");
    expect(armedAt(t)).toEqual([at(0)]);
  });

  it.each(["{{ trigger.payload.nope }}", "{{ 0 }}", "{{ trigger.payload.limit | nope }}"])(
    "records a failed run when the duration %s is none",
    async (template) => {
      const t = setup([{ for: { template } }]);
      const changed = t.changeOf("degraded");
      await t.deliver(changed);
      await t.deliver(changed);
      expect(t.dwells.dwells.size).toBe(0);
      expect([...t.runs.runs.values()].map((run) => run.status)).toEqual(["failed"]);
      expect([...t.runs.runs.values()][0]?.errorMessage).toContain("duration");
    },
  );

  it("fires once the outage at its end is over, by the sweeper", async () => {
    const t = setup();
    at(0);
    await t.change("degraded");
    const resolve = t.deps.resolveRunAsAccess;
    t.deps.resolveRunAsAccess = async () => {
      throw new Error("auth down");
    };
    at(5);
    await expect(t.fire()).rejects.toThrow("auth down");
    expect(t.dwells.dwells.size).toBe(1);
    t.deps.resolveRunAsAccess = resolve;
    await t.sweep();
    expect(t.values()).toEqual(["run-1"]);
  });
});

describe("one automation that cannot be handled now", () => {
  it("does not cost the others the event, and gets it with the next delivery", async () => {
    const t = setup([{}, {}, {}]);
    const resolve = t.deps.resolveRunAsAccess;
    t.deps.resolveRunAsAccess = async (id) => {
      if (id === "app-2") throw new Error("auth down");
      return resolve(id);
    };
    const fire = () =>
      handleTriggerFiring({
        deps: t.deps,
        automationStore: t.store,
        qualifiedEventId: "win.degraded",
        triggerPayload: { systemId: "s1", limit: 1 },
        actor: SYSTEM_ACTOR,
        contextKey: "s1",
        deliveryId: "event-1",
      });
    await expect(fire()).rejects.toThrow("auth down");
    expect(t.values()).toEqual(["run-1", "run-3"]);
    t.deps.resolveRunAsAccess = resolve;
    await fire();
    expect(t.values().toSorted()).toEqual(["run-1", "run-2", "run-3"]);
  });

  it("a window that cannot count throws, so the event is counted later", async () => {
    const t = setup([{ window: { count: 1, minutes: 5 } }]);
    const { recordAndCount } = t.deps.windowStore;
    t.deps.windowStore.recordAndCount = async () => {
      throw new Error("database down");
    };
    const changed = t.changeOf("degraded");
    await expect(t.deliver(changed)).rejects.toThrow("database down");
    t.deps.windowStore.recordAndCount = recordAndCount;
    await t.deliver(changed);
    expect(t.values()).toEqual(["run-1"]);
  });
});

describe("outcome triggers while their reads fail", () => {
  const down = async (): Promise<never> => {
    throw new Error("catalog down");
  };
  type Harness = ReturnType<typeof makeOutcomeHarness>;
  const breakages: Array<[string, (h: Harness) => () => void]> = [
    [
      "the target",
      (h) => {
        const outcomes = h.deps.outcomes;
        if (!outcomes) throw new Error("no outcomes");
        const { readerForApplication } = outcomes;
        outcomes.readerForApplication = down;
        return () => {
          outcomes.readerForApplication = readerForApplication;
        };
      },
    ],
    [
      "the entity states",
      (h) => {
        const { entityResolverFor } = h.deps;
        h.deps.entityResolverFor = () => down;
        return () => {
          h.deps.entityResolverFor = entityResolverFor;
        };
      },
    ],
    [
      "the period",
      (h) => {
        const { insertIfAbsent } = h.latchStore;
        h.latchStore.insertIfAbsent = down;
        return () => {
          h.latchStore.insertIfAbsent = insertIfAbsent;
        };
      },
    ],
  ];

  it.each(breakages)("%s: the event fires when it is delivered again", async (_, damage) => {
    const h = makeOutcomeHarness();
    for (const id of ["s1", "s2", "s3"]) h.setState(id, "healthy");
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    h.setState("s1", "unhealthy");
    const changed = healthChange({
      systemId: "s1",
      prevStatus: "healthy",
      nextStatus: "unhealthy",
    });
    const deliver = () =>
      handleDispatchJob({
        deps: h.deps,
        automationStore: storeOf([automation]),
        changeDerivers: h.changeDerivers,
        job: {
          reason: "trigger",
          automationId: automation.id,
          triggerId: HEALTH_OUTCOME_ID,
          ref: "health:s1",
          changed,
        },
        deliveryId: "change-1",
      });
    const repair = damage(h);
    await expect(deliver()).rejects.toThrow("catalog down");
    expect(h.runs.runs.size).toBe(0);
    repair();
    await deliver();
    expect(h.runs.runs.size).toBe(1);
    await deliver();
    expect(h.runs.runs.size).toBe(1);
  });

  it("a period set by a delivery that died before its run fires when repeated", async () => {
    const h = makeOutcomeHarness();
    for (const id of ["s1", "s2", "s3"]) h.setState(id, "healthy");
    h.setState("s1", "unhealthy");
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    const change = { dimension: "groups" as const, ids: ["g_pay"] };
    const deliver = (deliveryId: string) =>
      handleTargetMembershipChanged({
        deps: h.deps,
        automationStore: storeOf([automation]),
        change,
        deliveryId,
      });
    const { createRun } = h.deps.runStore;
    const { delete: release } = h.latchStore;
    h.deps.runStore.createRun = down;
    // The process is gone: nothing gives the period back.
    h.latchStore.delete = async () => {};
    await expect(deliver("change-1")).rejects.toThrow("catalog down");
    expect(h.latchStore.rows.size).toBe(1);
    h.deps.runStore.createRun = createRun;
    h.latchStore.delete = release;
    await deliver("change-2");
    expect(h.runs.runs.size).toBe(0);
    await deliver("change-1");
    expect(h.runs.runs.size).toBe(1);
  });

  it("a membership change that could not be evaluated is reported to the queue", async () => {
    const h = makeOutcomeHarness();
    h.setState("s1", "unhealthy");
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    const outcomes = h.deps.outcomes;
    if (!outcomes) throw new Error("no outcomes");
    const { readerForApplication } = outcomes;
    const run = () =>
      handleTargetMembershipChanged({
        deps: h.deps,
        automationStore: storeOf([automation]),
        change: { dimension: "groups", ids: ["g_pay"] },
        deliveryId: "change-1",
      });
    outcomes.readerForApplication = down;
    await expect(run()).rejects.toThrow("catalog down");
    outcomes.readerForApplication = readerForApplication;
    expect(await run()).toBe(1);
    expect(h.runs.runs.size).toBe(1);
  });
});
