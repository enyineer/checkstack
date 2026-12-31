import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  sloAccess,
  sloBreachAlertType,
  sloBreachProblem,
  sloResourceTypes,
} from "@checkstack/slo-common";
import { catalogAccess } from "@checkstack/catalog-common";
import { buildSloBreachProblemDispatch, sloBreachProblemReport } from "./problems";
import { notifyObjectiveDeleted, setObjectiveDeletedHook } from "./objective-deleted";

const MIN = 60_000;
const objective = { id: "obj-1", systemId: "sys-1", target: 99.9, windowDays: 30 };

function harness() {
  const sent: Array<ReturnType<typeof buildSloBreachProblemDispatch>> = [];
  const sim = createInMemoryProblems({ kind: sloBreachProblem, notify: async (context) => void sent.push(buildSloBreachProblemDispatch({ context })) });
  const publish = (budgetRemainingPercent: number) =>
    sim.handle.report(
      sloBreachProblemReport({
        objective,
        systemName: "Payments API",
        budgetRemainingPercent,
        availability: 99.82,
        evaluatedAt: sim.date(),
      }),
    );
  return { sim, sent, publish };
}

describe("SLO missed problem", () => {
  it("records the measured availability as evidence and in the summary", () => {
    const report = sloBreachProblemReport({
      objective,
      systemName: "Payments API",
      budgetRemainingPercent: 0,
      availability: 99.8234,
      evaluatedAt: new Date(0),
    });
    expect(report.evidence.availability).toBe(99.8234);
    expect(report.summary).toBe(
      "Payments API was up 99.82% of the last 30 days, target 99.9%. The allowed downtime is used up.",
    );
    // The summary is plain text (problem page, Home, AI tools): no markdown.
    expect(report.summary).not.toContain("**");
    const empty = sloBreachProblemReport({
      objective,
      systemName: "Payments API",
      budgetRemainingPercent: 0,
      availability: null,
      evaluatedAt: new Date(0),
    });
    expect("availability" in empty.evidence).toBe(false);
    expect(empty.summary).toContain("less than 99.9%");
  });

  it("names the one check it measures in the notification and in the evidence", async () => {
    const sent: Array<ReturnType<typeof buildSloBreachProblemDispatch>> = [];
    const sim = createInMemoryProblems({
      kind: sloBreachProblem,
      notify: async (context) => void sent.push(buildSloBreachProblemDispatch({ context })),
    });
    const report = sloBreachProblemReport({
      objective,
      systemName: "Payments API",
      checkName: "Login page",
      budgetRemainingPercent: -1,
      availability: 99.5,
      evaluatedAt: sim.date(),
    });
    expect(report.evidence.checkName).toBe("Login page");
    await sim.handle.report(report);
    expect(`${sent[0]!.title} ${sent[0]!.body}`).toContain("Login page");
  });

  it("a budget with something left is not a problem", async () => {
    const { sim, sent, publish } = harness();
    expect((await publish(12)).problemId).toBeNull();
    expect(sim.problems()).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("opens (critical) when the error budget is used up and tells the system's followers", async () => {
    const { sent, publish } = harness();
    const result = await publish(-0.5);
    expect(result.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      alertTypeId: sloBreachAlertType.id,
      about: [{ targetTypeId: "catalog.system", resourceKey: "sys-1" }],
      importance: "critical",
      title: "SLO missed: Payments API, 99.9% over 30 days",
      collapseKey: "slo.breach.obj-1",
    });
    expect(sent[0]!.action.url).toBe(result.href!);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
    // The notification (markdown) bolds the system; the stored summary does not.
    expect(sent[0]!.body).toBe(
      "**Payments API** was up 99.82% of the last 30 days, target 99.9%. The allowed downtime is used up.",
    );
  });

  it("exactly 0 % left counts as breached", async () => {
    const { publish } = harness();
    expect((await publish(0)).state).toBe("open");
  });

  it("recovers one hour after the budget is positive again", async () => {
    const { sim, sent, publish } = harness();
    await publish(-1);
    await sim.advance(10 * MIN);
    expect((await publish(0.2)).state).toBe("recovering");
    await sim.advance(59 * MIN);
    expect(sim.problems()[0]!.state).toBe("recovering");
    await sim.advance(1 * MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual([
      "SLO missed: Payments API, 99.9% over 30 days",
      "SLO on target again: Payments API, 99.9% over 30 days",
    ]);
    expect(sent[1]!.importance).toBe("info");
  });

  it("is deleted with its objective (through the objective-deleted hook)", async () => {
    const { sim, publish } = harness();
    await publish(-1);
    setObjectiveDeletedHook(async ({ objectiveId }) => {
      await sim.handle.deleteForSubject({ objectiveId });
    });
    await notifyObjectiveDeleted({ objectiveId: "obj-1" });
    setObjectiveDeletedHook(undefined);
    expect(sim.problems()).toHaveLength(0);
  });

  describe("read gate", () => {
    const key = { objectiveId: "obj-1", systemId: "sys-1" };
    const sloScope = (ids: string[]) => [
      { resourceType: sloResourceTypes.slo, scope: { kind: "ids" as const, ids } },
    ];
    const can = (facts: Parameters<typeof canReadProblemOfKind>[0]["facts"]) =>
      canReadProblemOfKind({ kind: sloBreachProblem, key, facts });

    it("a team grant on this objective can read it", () => {
      expect(can(staticGateFacts({ scopes: sloScope(["obj-1"]) }))).toBe(true);
    });
    it("a grant on another objective cannot", () => {
      expect(can(staticGateFacts({ scopes: sloScope(["obj-2"]) }))).toBe(false);
    });
    it("system read alone (no SLO read scope) cannot", () => {
      expect(can(staticGateFacts({ rules: [catalogAccess.system.read, sloAccess.slo.manage] }))).toBe(
        false,
      );
    });
    it("a service can", () => {
      expect(can(staticGateFacts({ isService: true }))).toBe(true);
    });
  });
});
