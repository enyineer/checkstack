import { describe, expect, it } from "bun:test";
import type {
  Automation,
  AutomationDefinition,
} from "@checkstack/automation-common";

import { createInMemoryLatchStore, settleLatch } from "../dispatch/latch-store";
import { outcomeTriggerFingerprint } from "../dispatch/outcome-gate";
import { sweepStaleLatches } from "../dispatch/stalled-sweeper";
import { deriveTriggerId } from "../dispatch/trigger-subscriber";
import {
  HEALTH_OUTCOME_ID,
  makeOutcomeHarness,
  outcomeAutomation,
  storeOf,
} from "../dispatch/outcome-test-fixtures";
import { createFakeProvider, lookupOf } from "./fake-target-providers";
import { handleTargetMembershipChanged } from "./membership";
import { staleLatchTriggerIds, withOutcomeLatchCleanup } from "./latch-cleanup";
import type { AutomationStore } from "../automation-store";
import type { LoadedAutomation } from "../dispatch/types";

const noop = () => {};
const logger = { debug: noop, info: noop, warn: noop, error: noop } as never;

const triggerIdOf = (automation: LoadedAutomation) => {
  const trigger = automation.definition.triggers[0];
  if (!trigger) throw new Error("no trigger");
  return trigger.id ?? deriveTriggerId(trigger);
};

describe("settleLatch", () => {
  it("fires once per met period and re-arms when no longer met", async () => {
    const store = createInMemoryLatchStore();
    const key = { store, automationId: "a", triggerId: "t", fingerprint: "f" };
    expect(await settleLatch({ ...key, met: true })).toEqual({ fired: true });
    expect(await settleLatch({ ...key, met: true })).toEqual({ fired: false });
    expect(await settleLatch({ ...key, met: false })).toEqual({ fired: false });
    expect(store.rows.size).toBe(0);
    expect(await settleLatch({ ...key, met: true })).toEqual({ fired: true });
  });

  it("drops a latch with another fingerprint", async () => {
    const store = createInMemoryLatchStore();
    await store.insertIfAbsent({ automationId: "a", triggerId: "t", fingerprint: "old" });
    expect(
      await settleLatch({ store, automationId: "a", triggerId: "t", fingerprint: "new", met: true }),
    ).toEqual({ fired: true });
  });
});

describe("latch cleanup on automation writes", () => {
  const automation = outcomeAutomation({
    trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
  });
  const asAutomation = (
    definition: AutomationDefinition,
    status: "enabled" | "disabled" = "enabled",
  ): Automation => ({
    id: automation.id,
    name: automation.name,
    status,
    definition,
    runAs: "app-1",
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  function setup() {
    const latchStore = createInMemoryLatchStore();
    let current = asAutomation(automation.definition);
    const inner: AutomationStore = {
      ...storeOf([automation]),
      getById: async () => current,
      update: async (input) => {
        current = asAutomation(
          (input.definition as AutomationDefinition | undefined) ?? current.definition,
          input.status ?? current.status,
        );
        return current;
      },
      toggle: async (_id, enabled) => {
        current = asAutomation(current.definition, enabled ? "enabled" : "disabled");
        return current;
      },
    };
    const store = withOutcomeLatchCleanup({ store: inner, latchStore, logger });
    const latch = () =>
      latchStore.insertIfAbsent({
        automationId: automation.id,
        triggerId: triggerIdOf(automation),
        fingerprint: "f",
      });
    return { store, latchStore, latch };
  }

  it("clears the latch when the target changes, keeps it on a rename", async () => {
    const { store, latchStore, latch } = setup();
    await latch();
    await store.update({ id: automation.id, name: "Renamed" });
    expect(latchStore.rows.size).toBe(1);
    await store.update({ id: automation.id, definition: automation.definition });
    expect(latchStore.rows.size).toBe(1);
    const changed = {
      ...automation.definition,
      triggers: [{ ...automation.definition.triggers[0]!, target: { groups: ["g_web"] } }],
    };
    await store.update({ id: automation.id, definition: changed });
    expect(latchStore.rows.size).toBe(0);
  });

  it("clears latches on disable and delete", async () => {
    const { store, latchStore, latch } = setup();
    await latch();
    await store.toggle(automation.id, false);
    expect(latchStore.rows.size).toBe(0);
    await latch();
    await store.update({ id: automation.id, status: "disabled" });
    expect(latchStore.rows.size).toBe(0);
    await latch();
    await store.delete(automation.id);
    expect(latchStore.rows.size).toBe(0);
  });

  it("staleLatchTriggerIds lists changed and removed triggers", () => {
    const before = automation.definition;
    const behaviorChanged = {
      ...before,
      triggers: [{ ...before.triggers[0]!, behavior: "all" as const }],
    };
    expect(staleLatchTriggerIds({ before, after: before })).toEqual([]);
    expect(staleLatchTriggerIds({ before, after: behaviorChanged })).toEqual([
      triggerIdOf(automation),
    ]);
    expect(staleLatchTriggerIds({ before, after: { ...before, triggers: [] } })).toEqual([
      triggerIdOf(automation),
    ]);
  });
});

describe("sweepStaleLatches (backstop)", () => {
  it("deletes stale, disabled and no-longer-met latches; keeps a met one", async () => {
    const h = makeOutcomeHarness();
    for (const id of ["s1", "s2", "s3"]) h.setState(id, "healthy");
    h.setState("s1", "unhealthy");
    const met = outcomeAutomation({
      id: "met",
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    const notMet = outcomeAutomation({
      id: "not-met",
      trigger: { target: { groups: ["g_web"] }, behavior: "all" },
    });
    const edited = outcomeAutomation({
      id: "edited",
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    const disabled = {
      ...outcomeAutomation({
        id: "disabled",
        trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
      }),
      status: "disabled" as const,
    };
    for (const a of [met, notMet, disabled]) {
      await h.latchStore.insertIfAbsent({
        automationId: a.id,
        triggerId: triggerIdOf(a),
        fingerprint: outcomeTriggerFingerprint(a.definition.triggers[0]!),
      });
    }
    await h.latchStore.insertIfAbsent({
      automationId: edited.id,
      triggerId: triggerIdOf(edited),
      fingerprint: "from-an-older-definition",
    });
    await h.latchStore.insertIfAbsent({
      automationId: "gone",
      triggerId: "t",
      fingerprint: "f",
    });

    await sweepStaleLatches({
      deps: h.deps,
      automationStore: storeOf([met, notMet, edited, disabled]),
      logger,
    });
    expect([...h.latchStore.rows.values()].map((r) => r.automationId)).toEqual(["met"]);
  });
});

describe("target membership changes", () => {
  it("re-evaluates first / all aggregates when a system joins or leaves a group", async () => {
    const h = makeOutcomeHarness();
    const groups = {
      entries: {
        g_pay: { name: "Payments", systems: ["s1", "s2"] },
      } as Record<string, { name: string; systems: string[] }>,
    };
    h.deps.outcomes = {
      ...h.deps.outcomes!,
      targets: lookupOf([
        createFakeProvider({
          dimension: "systems",
          data: {
            entries: Object.fromEntries(
              ["s1", "s2", "s3"].map((id) => [id, { name: id, systems: [id] }]),
            ),
          },
        }),
        createFakeProvider({ dimension: "groups", data: groups }),
      ]),
    };
    for (const id of ["s1", "s2"]) h.setState(id, "healthy");
    h.setState("s3", "unhealthy");
    const first = outcomeAutomation({
      id: "first",
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    const each = outcomeAutomation({
      id: "each",
      trigger: { target: { groups: ["g_pay"] } },
    });
    const store = storeOf([first, each]);
    const change = { dimension: "groups" as const, ids: ["g_pay"] };

    // Nothing holds yet: no run.
    expect(
      await handleTargetMembershipChanged({ deps: h.deps, automationStore: store, change, logger }),
    ).toBe(1);
    expect(h.runs.runs.size).toBe(0);

    // The unhealthy s3 joins the group: first fires (once).
    groups.entries.g_pay!.systems.push("s3");
    await handleTargetMembershipChanged({ deps: h.deps, automationStore: store, change, logger });
    await handleTargetMembershipChanged({ deps: h.deps, automationStore: store, change, logger });
    const runs = [...h.runs.runs.values()];
    expect(runs.map((r) => r.automationId)).toEqual(["first"]);
    expect(runs[0]?.triggerEventId).toBe(HEALTH_OUTCOME_ID);
    expect(runs[0]?.triggerPayload).toMatchObject({
      members: { holding: 1, total: 3 },
      target: { matchedBy: ["groups"] },
      membershipChange: change,
    });

    // s3 leaves again: the latch re-arms without firing.
    groups.entries.g_pay!.systems.pop();
    await handleTargetMembershipChanged({ deps: h.deps, automationStore: store, change, logger });
    expect(h.latchStore.rows.size).toBe(0);
    expect(h.runs.runs.size).toBe(1);
  });
});
