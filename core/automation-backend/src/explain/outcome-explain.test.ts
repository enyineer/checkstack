import { describe, expect, it } from "bun:test";
import {
  HEALTH_OUTCOME_ID,
  healthChange,
  makeOutcomeHarness,
  outcomeAutomation,
} from "../dispatch/outcome-test-fixtures";
import { buildMemberChanges, explainOutcomeTrigger } from "./outcome-explain";
import { explainOutcomeFiring } from "./explain-run";

type Harness = ReturnType<typeof makeOutcomeHarness>;

async function explain({
  h,
  trigger,
  changed,
  occurred,
}: {
  h: Harness;
  trigger: Record<string, unknown>;
  changed?: ReturnType<typeof healthChange>;
  occurred?: boolean;
}) {
  const automation = outcomeAutomation({ trigger });
  return explainOutcomeTrigger({
    deps: h.deps,
    automation,
    trigger: automation.definition.triggers[0]!,
    triggerId: "t0",
    source: changed
      ? { kind: "change", changed, occurred }
      : { kind: "none", note: "No sample change." },
  });
}

const titles = (items: ReadonlyArray<{ title: unknown }>) => items.map((i) => JSON.stringify(i.title));

describe("explainOutcomeTrigger", () => {
  it("each: walks target -> edge -> behavior with the membership reason", async () => {
    const h = makeOutcomeHarness();
    h.setState("s1", "unhealthy");
    const result = await explain({
      h,
      trigger: { target: { groups: ["g_pay"] } },
      changed: healthChange({ systemId: "s1", prevStatus: "healthy", nextStatus: "unhealthy" }),
    });
    expect(result.matched).toBe(true);
    const all = titles(result.items).join("\n");
    expect(all).toContain("The trigger covers");
    expect(all).toContain("just became true");
    expect(all).toContain("It starts a run for this system");
    expect(JSON.stringify(result.items)).toContain("Payments");
    expect(result.outcome.edge?.verdict).toBeDefined();
  });

  it("each: a recorded firing matches although the member recovered since", async () => {
    const h = makeOutcomeHarness();
    const input = {
      h,
      trigger: { target: { groups: ["g_pay"] } },
      changed: healthChange({ systemId: "s1", prevStatus: "unhealthy", nextStatus: "healthy" }),
    };
    expect((await explain(input)).matched).toBe(false);
    const recorded = await explain({ ...input, occurred: true });
    expect(recorded.matched).toBe(true);
    expect(titles(recorded.items).join("\n")).toContain("happened");
  });

  it("each: a member outside the target does not match and says why", async () => {
    const h = makeOutcomeHarness();
    h.setState("s5", "unhealthy");
    const result = await explain({
      h,
      trigger: { target: { groups: ["g_pay"] } },
      changed: healthChange({ systemId: "s5", prevStatus: "healthy", nextStatus: "unhealthy" }),
    });
    expect(result.matched).toBe(false);
  });

  it("all: reports holding / total over the target", async () => {
    const h = makeOutcomeHarness();
    h.setState("s1", "unhealthy");
    h.setState("s2", "healthy");
    h.setState("s3", "unhealthy");
    const result = await explain({
      h,
      trigger: { target: { groups: ["g_pay"] }, behavior: "all" },
      changed: healthChange({ systemId: "s1", prevStatus: "healthy", nextStatus: "unhealthy" }),
    });
    expect(result.outcome.aggregate).toMatchObject({ holding: 2, total: 3, met: false });
    expect(result.matched).toBe(false);
  });

  it("an unknown outcome fails with a clear step", async () => {
    const h = makeOutcomeHarness();
    const automation = outcomeAutomation({ trigger: { target: { groups: ["g_pay"] } } });
    const result = await explainOutcomeTrigger({
      deps: h.deps,
      automation,
      trigger: { ...automation.definition.triggers[0]!, event: "nope.missing" },
      triggerId: "t0",
      source: { kind: "none", note: "" },
    });
    expect(result.matched).toBe(false);
    expect(result.items[0]?.title).toContain("no longer available");
  });
});

describe("buildMemberChanges", () => {
  const at = new Date("2026-01-01T10:00:00Z");
  it("reverts the fields of the latest change set into prev", () => {
    const [change] = buildMemberChanges({
      kind: "health",
      instanceId: "s1",
      current: { systemId: "s1", status: "unhealthy" },
      transitions: [
        { field: "status", fromValue: "healthy", transitionedAt: at },
        { field: "status", fromValue: "unknown", transitionedAt: new Date("2025-12-01T00:00:00Z") },
      ],
    });
    expect(change?.prev).toEqual({ systemId: "s1", status: "healthy" });
    expect(change?.next).toEqual({ systemId: "s1", status: "unhealthy" });
    expect(change?.changedFields).toEqual(["status"]);
    expect(change?.occurredAt).toBe(at.toISOString());
  });

  it("walks back through every recorded change to the creation", () => {
    const changes = buildMemberChanges({
      kind: "incident",
      instanceId: "i1",
      current: { status: "resolved", severity: "major" },
      transitions: [
        { field: "status", fromValue: "fixing", transitionedAt: at },
        { field: "status", fromValue: "investigating", transitionedAt: new Date("2025-12-01T00:00:00Z") },
      ],
    });
    expect(changes.map((c) => [c.prev?.status, c.next?.status])).toEqual([
      ["fixing", "resolved"],
      ["investigating", "fixing"],
      [undefined, "investigating"],
    ]);
    expect(changes.at(-1)?.prev).toBeNull();
  });

  it("without transitions the instance reads as just created", () => {
    const [change] = buildMemberChanges({
      kind: "health",
      instanceId: "s1",
      current: { systemId: "s1", status: "healthy" },
      transitions: [],
      now: at,
    });
    expect(change?.prev).toBeNull();
    expect(change?.changedFields).toEqual(["systemId", "status"]);
  });
});

describe("explainOutcomeFiring", () => {
  const firing = (trigger: object, payload: Record<string, unknown>) =>
    explainOutcomeFiring({
      trigger: { event: HEALTH_OUTCOME_ID, target: { groups: ["g_pay"] }, ...trigger },
      payload,
    } as Parameters<typeof explainOutcomeFiring>[0]);

  it("says how many of the chosen systems were affected", () => {
    expect(firing({ behavior: "all" }, { members: { holding: 3, total: 3 } })).toContain(
      "3 of 3 chosen systems were affected.",
    );
  });

  it("adds nothing for a trigger that reacts to each system", () => {
    expect(firing({ behavior: "each" }, { systemId: "s1" })).toBeUndefined();
  });
});
