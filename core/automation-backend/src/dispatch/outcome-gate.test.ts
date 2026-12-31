import { describe, expect, it } from "bun:test";
import type { EntityChanged } from "@checkstack/automation-common";

import { handleDispatchJob } from "./stage2-dispatch";
import {
  evaluateAggregate,
  OUTCOME_AGGREGATE_INSTANCE_CAP,
  OUTCOME_ARMED_STATUS,
  OUTCOME_TARGET_CONTEXT_KEY,
} from "./outcome-gate";
import { fireDwell } from "./dwell";
import { startRunRespectingMode } from "./trigger-subscriber";
import {
  HEALTH_OUTCOME_ID,
  healthChange,
  makeOutcomeHarness,
  outcomeAutomation,
  storeOf,
} from "./outcome-test-fixtures";
import { fakeReader } from "../outcomes/fake-target-providers";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { systemRule } from "./run-as";
import type { LoadedAutomation } from "./types";

type Harness = ReturnType<typeof makeOutcomeHarness>;

async function dispatch({
  h,
  automation,
  changed,
}: {
  h: Harness;
  automation: LoadedAutomation;
  changed: EntityChanged;
}) {
  await handleDispatchJob({
    deps: h.deps,
    automationStore: storeOf([automation]),
    changeDerivers: h.changeDerivers,
    job: {
      reason: "trigger",
      automationId: automation.id,
      triggerId: HEALTH_OUTCOME_ID,
      ref: `${changed.kind}:${changed.id}`,
      changed,
    },
  });
}

const runsOf = (h: Harness) => [...h.runs.runs.values()];

/** Apply a status change: update the durable state, then dispatch it. */
async function transition({
  h,
  automation,
  systemId,
  environmentId,
  from,
  to,
}: {
  h: Harness;
  automation: LoadedAutomation;
  systemId: string;
  environmentId?: string;
  from: string;
  to: string;
}) {
  h.setState(systemId, to, environmentId);
  await dispatch({
    h,
    automation,
    changed: healthChange({ systemId, environmentId, prevStatus: from, nextStatus: to }),
  });
}

describe("outcome gate: behavior each", () => {
  const groupTarget = { target: { groups: ["g_pay"] } };

  it("fires on the rising edge for a member, with the outcome payload", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({ trigger: groupTarget });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    const runs = runsOf(h);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.contextKey).toBe("s1");
    expect(runs[0]?.triggerPayload).toMatchObject({
      systemId: "s1",
      status: "unhealthy",
      entity: { kind: "health", id: "s1" },
      outcome: { id: HEALTH_OUTCOME_ID, params: { includeDegraded: false } },
      target: { matchedBy: ["groups"] },
    });
    expect(h.recorder.calls.map((c) => c.value)).toEqual(["s1"]);
  });

  it("does not fire for a system outside the target", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({ trigger: groupTarget });
    await transition({ h, automation, systemId: "s4", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(0);
  });

  it("does not fire for an excluded system", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"], exclude: { systems: ["s2"] } } },
    });
    await transition({ h, automation, systemId: "s2", from: "healthy", to: "unhealthy" });
    await transition({ h, automation, systemId: "s3", from: "healthy", to: "unhealthy" });
    expect(runsOf(h).map((r) => r.contextKey)).toEqual(["s3"]);
  });

  it("detects the edge in both directions and ignores a non-edge", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({ trigger: groupTarget });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    // Still unhealthy (another field changed): no edge.
    await transition({ h, automation, systemId: "s1", from: "unhealthy", to: "unhealthy" });
    // Falling edge: no run.
    await transition({ h, automation, systemId: "s1", from: "unhealthy", to: "healthy" });
    // Rising again: fires again.
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(2);
  });

  it("applies the params (includeDegraded)", async () => {
    const h = makeOutcomeHarness();
    const plain = outcomeAutomation({ id: "plain", trigger: groupTarget });
    const degraded = outcomeAutomation({
      id: "degraded",
      trigger: { ...groupTarget, config: { includeDegraded: true } },
    });
    await transition({ h, automation: plain, systemId: "s1", from: "healthy", to: "degraded" });
    await transition({ h, automation: degraded, systemId: "s1", from: "healthy", to: "degraded" });
    expect(runsOf(h).map((r) => r.automationId)).toEqual(["degraded"]);
  });

  it("limits instance matching to the targeted environment slices", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"], environments: ["e_prod"] } },
    });
    // The rollup instance is not an environment slice.
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    // Another environment's slice.
    await transition({
      h,
      automation,
      systemId: "s1",
      environmentId: "e_stage",
      from: "healthy",
      to: "unhealthy",
    });
    // The production slice of a group member linked to production.
    await transition({
      h,
      automation,
      systemId: "s1",
      environmentId: "e_prod",
      from: "healthy",
      to: "unhealthy",
    });
    // s2 is in the group but not linked to production.
    await transition({
      h,
      automation,
      systemId: "s2",
      environmentId: "e_prod",
      from: "healthy",
      to: "unhealthy",
    });
    expect(runsOf(h).map((r) => r.contextKey)).toEqual(["s1::e_prod"]);
  });

  it("skips excluded environment slices", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"], exclude: { environments: ["e_prod"] } } },
    });
    await transition({
      h,
      automation,
      systemId: "s1",
      environmentId: "e_prod",
      from: "healthy",
      to: "unhealthy",
    });
    await transition({
      h,
      automation,
      systemId: "s2",
      environmentId: "e_stage",
      from: "healthy",
      to: "unhealthy",
    });
    expect(runsOf(h).map((r) => r.contextKey)).toEqual(["s2::e_stage"]);
  });

  it("excludes members the run-as cannot read", async () => {
    const h = makeOutcomeHarness({ readable: new Set(["s1", "g_pay"]) });
    const automation = outcomeAutomation({ trigger: groupTarget });
    await transition({ h, automation, systemId: "s2", from: "healthy", to: "unhealthy" });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    expect(runsOf(h).map((r) => r.contextKey)).toEqual(["s1"]);
  });

  it("fails closed without a run-as or a target", async () => {
    const h = makeOutcomeHarness();
    await transition({
      h,
      automation: outcomeAutomation({ trigger: groupTarget, runAs: null }),
      systemId: "s1",
      from: "healthy",
      to: "unhealthy",
    });
    await transition({
      h,
      automation: outcomeAutomation({ trigger: {} }),
      systemId: "s2",
      from: "healthy",
      to: "unhealthy",
    });
    expect(runsOf(h)).toHaveLength(0);
  });

  it("does not fire without the outcome runtime", async () => {
    const h = makeOutcomeHarness();
    h.deps.outcomes = undefined;
    const automation = outcomeAutomation({ trigger: groupTarget });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(0);
  });
});

describe("outcome gate and the service account", () => {
  const first = outcomeAutomation({
    trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
  });
  const goesDown = healthChange({
    systemId: "s1",
    prevStatus: "healthy",
    nextStatus: "unhealthy",
  });
  const seeded = () => {
    const h = makeOutcomeHarness();
    for (const id of ["s1", "s2", "s3"]) h.setState(id, "healthy");
    h.deps.entityReadRequirements = ({ id }) => [
      { rule: systemRule("read"), ids: [id] },
    ];
    h.setState("s1", "unhealthy");
    return h;
  };

  it("fires on the retry when the account lookup or the access read failed", async () => {
    const down = async () => {
      throw new Error("auth is down");
    };
    for (const broken of [
      down,
      async () => ({ ...fakeRunAsAccess(), accessibleIds: down }),
    ]) {
      const h = seeded();
      h.deps.resolveRunAsAccess = broken;
      await expect(
        dispatch({ h, automation: first, changed: goesDown }),
      ).rejects.toThrow("auth is down");
      expect(h.latchStore.rows.size).toBe(0);
      h.deps.resolveRunAsAccess = async () => fakeRunAsAccess();
      await dispatch({ h, automation: first, changed: goesDown });
      expect(runsOf(h)).toHaveLength(1);
      expect(h.latchStore.rows.size).toBe(1);
    }
  });

  it("gives the period back when the run cannot be created", async () => {
    const h = seeded();
    const { createRun } = h.deps.runStore;
    h.deps.runStore.createRun = async () => {
      throw new Error("database is down");
    };
    await expect(
      dispatch({ h, automation: first, changed: goesDown }),
    ).rejects.toThrow("database is down");
    expect(h.latchStore.rows.size).toBe(0);
    h.deps.runStore.createRun = createRun;
    await dispatch({ h, automation: first, changed: goesDown });
    expect(runsOf(h)).toHaveLength(1);
  });

  it("claims no period for a change the account may not read", async () => {
    const h = seeded();
    h.deps.resolveRunAsAccess = async () => fakeRunAsAccess({ accessRules: [] });
    await dispatch({ h, automation: first, changed: goesDown });
    expect(runsOf(h)).toEqual([]);
    expect(h.latchStore.rows.size).toBe(0);
  });
});

describe("outcome trigger of a deleted service account", () => {
  it("records a failed run that says so, instead of staying silent", async () => {
    const h = makeOutcomeHarness();
    h.deps.resolveRunAsAccess = async () => {};
    const automation = outcomeAutomation({ trigger: { target: { groups: ["g_pay"] } } });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(1);
    expect(runsOf(h)[0]).toMatchObject({ status: "failed" });
    expect(JSON.stringify(runsOf(h)[0])).toContain("was deleted");
  });
});

describe("outcome gate: behavior first / all", () => {
  const seed = (h: Harness) => {
    for (const id of ["s1", "s2", "s3", "s4"]) h.setState(id, "healthy");
  };

  it("first fires when holding goes 0 -> 1, then re-arms at 0", async () => {
    const h = makeOutcomeHarness();
    seed(h);
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    await transition({ h, automation, systemId: "s2", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(1);
    expect(runsOf(h)[0]?.contextKey).toBe(OUTCOME_TARGET_CONTEXT_KEY);
    expect(runsOf(h)[0]?.triggerPayload).toMatchObject({
      members: { holding: 1, total: 3 },
    });
    expect(h.latchStore.rows.size).toBe(1);

    await transition({ h, automation, systemId: "s1", from: "unhealthy", to: "healthy" });
    expect(h.latchStore.rows.size).toBe(1);
    await transition({ h, automation, systemId: "s2", from: "unhealthy", to: "healthy" });
    expect(h.latchStore.rows.size).toBe(0);

    await transition({ h, automation, systemId: "s3", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(2);
  });

  it("all fires only when every member holds", async () => {
    const h = makeOutcomeHarness();
    seed(h);
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "all" },
    });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    await transition({ h, automation, systemId: "s2", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(0);
    await transition({ h, automation, systemId: "s3", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(1);
    expect(runsOf(h)[0]?.triggerPayload).toMatchObject({
      members: { holding: 3, total: 3 },
    });
  });

  it("unreadable members do not count for N", async () => {
    const h = makeOutcomeHarness({ readable: new Set(["s1", "s2"]) });
    seed(h);
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "all" },
    });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    await transition({ h, automation, systemId: "s2", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(1);
    expect(runsOf(h)[0]?.triggerPayload).toMatchObject({
      members: { holding: 2, total: 2 },
    });
  });

  it("ignores a change of a system outside the target", async () => {
    const h = makeOutcomeHarness();
    seed(h);
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    await transition({ h, automation, systemId: "s4", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(0);
    expect(h.reads).toHaveLength(0);
  });

  for (const serializeLatch of [true, false]) {
    it(`two concurrent changes fire exactly once (lock: ${serializeLatch})`, async () => {
      const h = makeOutcomeHarness({ serializeLatch });
      seed(h);
      const automation = outcomeAutomation({
        trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
      });
      h.setState("s1", "unhealthy");
      h.setState("s2", "unhealthy");
      await Promise.all([
        dispatch({
          h,
          automation,
          changed: healthChange({ systemId: "s1", prevStatus: "healthy", nextStatus: "unhealthy" }),
        }),
        dispatch({
          h,
          automation,
          changed: healthChange({ systemId: "s2", prevStatus: "healthy", nextStatus: "unhealthy" }),
        }),
      ]);
      expect(runsOf(h)).toHaveLength(1);
    });
  }

  it("treats a latch from an earlier trigger version as stale", async () => {
    const h = makeOutcomeHarness();
    seed(h);
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "first" },
    });
    await h.latchStore.insertIfAbsent({
      automationId: automation.id,
      triggerId: "healthcheck_system_becomes_unhealthy",
      fingerprint: "old",
    });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(1);
  });

  it(`fails closed above ${OUTCOME_AGGREGATE_INSTANCE_CAP} instances`, async () => {
    const h = makeOutcomeHarness();
    const registered = h.outcomeRegistry.getOutcome(HEALTH_OUTCOME_ID);
    if (!registered || !h.deps.outcomes) throw new Error("setup");
    const verdict = await evaluateAggregate({
      outcome: {
        ...registered,
        instancesFor: async () =>
          Array.from({ length: OUTCOME_AGGREGATE_INSTANCE_CAP + 1 }, (_, i) => `i${i}`),
      },
      target: { groups: ["g_pay"] },
      behavior: "first",
      params: { includeDegraded: false },
      outcomeDeps: h.deps.outcomes,
      reader: fakeReader,
      entityResolverFor: h.deps.entityResolverFor,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain("at most 500");
  });
});

describe("outcome triggers with for: (dwell)", () => {
  it("arms with the outcome status and re-confirms by re-reading the instance", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, for: { minutes: 5 } },
    });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    expect(runsOf(h)).toHaveLength(0);
    const [dwell] = [...h.dwells.dwells.values()];
    expect(dwell?.armedStatus).toBe(OUTCOME_ARMED_STATUS);
    expect(dwell?.contextKey).toBe("s1");
    if (!dwell) throw new Error("no dwell");

    await fireDwell({
      deps: h.deps,
      automationStore: storeOf([automation]),
      dwell,
      startRun: startRunRespectingMode,
    });
    expect(runsOf(h)).toHaveLength(1);
  });

  it("does not fire when the outcome stopped holding before expiry", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, for: { minutes: 5 } },
    });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    const [dwell] = [...h.dwells.dwells.values()];
    if (!dwell) throw new Error("no dwell");
    // The state recovered without the falling change being dispatched.
    h.setState("s1", "healthy");
    await fireDwell({
      deps: h.deps,
      automationStore: storeOf([automation]),
      dwell,
      startRun: startRunRespectingMode,
    });
    expect(runsOf(h)).toHaveLength(0);
  });

  it("the falling edge cancels the pending dwell", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, for: { minutes: 5 } },
    });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    expect(h.dwells.dwells.size).toBe(1);
    await transition({ h, automation, systemId: "s1", from: "unhealthy", to: "healthy" });
    expect(h.dwells.dwells.size).toBe(0);
  });

  it("an aggregate dwell re-evaluates the aggregate at expiry", async () => {
    const h = makeOutcomeHarness();
    for (const id of ["s1", "s2", "s3"]) h.setState(id, "healthy");
    const automation = outcomeAutomation({
      trigger: { target: { groups: ["g_pay"] }, behavior: "first", for: { minutes: 5 } },
    });
    await transition({ h, automation, systemId: "s1", from: "healthy", to: "unhealthy" });
    const [dwell] = [...h.dwells.dwells.values()];
    expect(dwell?.contextKey).toBe(OUTCOME_TARGET_CONTEXT_KEY);
    if (!dwell) throw new Error("no dwell");
    await fireDwell({
      deps: h.deps,
      automationStore: storeOf([automation]),
      dwell,
      startRun: startRunRespectingMode,
    });
    expect(runsOf(h)).toHaveLength(1);
  });
});
