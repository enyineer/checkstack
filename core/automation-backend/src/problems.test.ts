import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { createMockLogger, stubRpcClient } from "@checkstack/test-utils-backend";
import { createInMemoryProblems } from "@checkstack/problems-backend/src/testing";
import { canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  automationAccess,
  automationProblem,
  automationProblemsAlertType,
  automationResourceTypes,
  automationRunFailingProblem,
  deriveAutomationProblemKey,
} from "@checkstack/automation-common";
import {
  buildAutomationProblemDispatch,
  buildRunFailingDispatch,
  closeProblemConfigSchema,
  createCloseProblemAction,
  createOpenProblemAction,
  createRunFailingReporter,
  openProblemConfigSchema,
  problemArtifactSchema,
} from "./problems";

const ctx = {
  automationId: "auto-1",
  contextKey: null,
  consumedArtifacts: {},
  logger: createMockLogger() as Logger,
  getService: async <T,>(): Promise<T> => {
    throw new Error("not used");
  },
  rpcClient: stubRpcClient({ forPlugin: () => ({}) }),
};
const names: Record<string, string> = { "auto-1": "Watch payments" };
const loadAutomationName = async (id: string) => names[id] ?? null;

describe("Automation failing problem", () => {
  function harness() {
    const sent: Array<ReturnType<typeof buildRunFailingDispatch>> = [];
    const sim = createInMemoryProblems(automationRunFailingProblem, {
      notify: async (context) =>
        void sent.push(buildRunFailingDispatch({ context, managerUserIds: ["manager-1"] })),
    });
    const report = createRunFailingReporter({
      handle: sim.handle,
      loadAutomationName,
      now: () => sim.date(),
    });
    const run = (runId: string, status: "success" | "failed" | "cancelled" | "skipped") =>
      report({ runId, automationId: "auto-1", status, errorMessage: "HTTP 500: boom", triggerEventId: "x.y" });
    return { sim, sent, run, report };
  }

  it("opens on a failed run and tells the automation's managers", async () => {
    const { sim, sent, run } = harness();
    await run("r1", "failed");
    expect(sim.problems()[0]!.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.title).toBe("Automation failing: Watch payments");
    expect(sent[0]!.alertTypeId).toBe(automationProblemsAlertType.alertTypeId);
    expect(sent[0]!.defaultFollowerUserIds).toEqual(["manager-1"]);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
    expect(sim.problems()[0]!.summary).toContain("HTTP 500: boom");
  });

  it("closes at the next successful run; cancelled and skipped runs change nothing", async () => {
    const { sim, sent, run } = harness();
    await run("r1", "failed");
    await run("r2", "cancelled");
    await run("r3", "skipped");
    expect(sim.problems()[0]!.state).toBe("open");
    await run("r4", "success");
    await sim.advance(0);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual([
      "Automation failing: Watch payments",
      "Automation recovered: Watch payments",
    ]);
  });

  it("a successful run with nothing open and a deleted automation report nothing", async () => {
    const { sim, sent, run, report } = harness();
    await run("r1", "success");
    await report({ runId: "r2", automationId: "gone", status: "failed", errorMessage: null, triggerEventId: null });
    expect(sim.problems()).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("is readable through the automation's read access only", () => {
    const key = { automationId: "auto-1" };
    const teamOn = (ids: string[]) =>
      staticGateFacts({
        scopes: [{ resourceType: automationResourceTypes.automation, scope: { kind: "ids", ids } }],
      });
    expect(canReadProblemOfKind({ kind: automationRunFailingProblem, key, facts: teamOn(["auto-1"]) })).toBe(true);
    expect(canReadProblemOfKind({ kind: automationRunFailingProblem, key, facts: teamOn(["auto-2"]) })).toBe(false);
    expect(canReadProblemOfKind({ kind: automationRunFailingProblem, key, facts: staticGateFacts({}) })).toBe(false);
    expect(
      canReadProblemOfKind({ kind: automationRunFailingProblem, key, facts: staticGateFacts({ isService: true }) }),
    ).toBe(true);
    expect(automationRunFailingProblem.gate).toEqual({
      by: "resource",
      resourceType: automationResourceTypes.automation,
      rule: automationAccess.read,
    });
  });
});

describe("Open problem / Close problem actions", () => {
  function harness() {
    const sent: Array<ReturnType<typeof buildAutomationProblemDispatch>> = [];
    const sim = createInMemoryProblems(automationProblem, {
      notify: async (context) => void sent.push(buildAutomationProblemDispatch({ context })),
    });
    const deps = { handle: sim.handle, loadAutomationName, now: () => sim.date() };
    return { sim, sent, open: createOpenProblemAction(deps), close: createCloseProblemAction(deps) };
  }
  const openConfig = (input: Record<string, unknown>) => openProblemConfigSchema.parse(input);
  const closeConfig = (input: Record<string, unknown>) => closeProblemConfigSchema.parse(input);

  it("opens a problem about a system and produces a typed problem artifact", async () => {
    const { sim, sent, open } = harness();
    const result = await open.execute({
      ...ctx,
      runId: "run-1",
      config: openConfig({
        title: "Payments DB slow",
        systemId: "sys-1",
        environmentId: "prod",
        facts: { latencyMs: 950 },
      }),
    });
    expect(result.success).toBe(true);
    const artifact = problemArtifactSchema.parse(result.artifact);
    expect(artifact.state).toBe("open");
    expect(artifact.href).toBe(`/problems/${artifact.problemId}`);
    expect(artifact.key).toBe("system:sys-1:prod");
    expect(artifact.kindId).toBe(automationProblem.kindId);
    const [problem] = sim.problems();
    expect(problem!.systemId).toBe("sys-1");
    expect(problem!.environmentId).toBe("prod");
    expect(problem!.severity).toBe("error");
    expect(sent[0]!.originEnvironmentId).toBe("prod");
    expect(sent[0]!.title).toBe("Payments DB slow");
  });

  it("a later run closes the same problem through the derived key, and closing twice is harmless", async () => {
    const { sim, sent, open, close } = harness();
    await open.execute({ ...ctx, runId: "run-1", config: openConfig({ title: "Down", systemId: "sys-1" }) });
    const closed = await close.execute({ ...ctx, runId: "run-2", config: closeConfig({ systemId: "sys-1" }) });
    await sim.advance(0);
    expect(closed.success).toBe(true);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual(["Down", "Resolved: Down"]);
    const again = await close.execute({ ...ctx, runId: "run-3", config: closeConfig({ systemId: "sys-1" }) });
    expect(again.success).toBe(true);
    expect(problemArtifactSchema.parse(again.artifact).problemId).toBeNull();
  });

  it("opening again while open updates it; a severity increase escalates once", async () => {
    const { sim, sent, open } = harness();
    await open.execute({ ...ctx, runId: "run-1", config: openConfig({ title: "Slow", key: "db", severity: "warning" }) });
    await open.execute({ ...ctx, runId: "run-2", config: openConfig({ title: "Very slow", key: "db", severity: "critical" }) });
    expect(sim.problems()).toHaveLength(1);
    expect(sim.problems()[0]!.title).toBe("Very slow");
    expect(sent.map((s) => s.importance)).toEqual(["warning", "critical"]);
  });

  it("a close with recoveryMinutes waits before it closes", async () => {
    const { sim, open, close } = harness();
    await open.execute({ ...ctx, runId: "run-1", config: openConfig({ title: "Slow", key: "db" }) });
    const result = await close.execute({
      ...ctx,
      runId: "run-2",
      config: closeConfig({ key: "db", recoveryMinutes: 5 }),
    });
    expect(problemArtifactSchema.parse(result.artifact).state).toBe("recovering");
    await sim.advance(5 * 60_000);
    expect(sim.problems()[0]!.state).toBe("closed");
  });

  it("dry runs describe the change and change nothing", async () => {
    const { sim, open, close } = harness();
    const plan = await open.dryRun!({ ...ctx, runId: "run-1", config: openConfig({ title: "Slow", systemId: "sys-1" }) });
    expect(plan.success).toBe(true);
    expect(plan.dryRun?.summary).toContain('Would open the problem "Slow" (error) about system sys-1');
    const closePlan = await close.dryRun!({ ...ctx, runId: "run-1", config: closeConfig({ systemId: "sys-1" }) });
    expect(closePlan.dryRun?.summary).toContain("closing would change nothing");
    expect(sim.problems()).toHaveLength(0);
  });

  it("dry runs reject an invalid draft with every issue at once", async () => {
    const { sim, open } = harness();
    const facts = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`f${i}`, i]));
    const plan = await open.dryRun!({
      ...ctx,
      runId: "run-1",
      config: openConfig({ title: "Slow", environmentId: "prod", facts }),
    });
    expect(plan.success).toBe(false);
    expect(plan.error).toContain("an environment needs a system");
    expect(plan.error).toContain("At most 50 facts");
    const executed = await open.execute({
      ...ctx,
      runId: "run-1",
      config: openConfig({ title: "Slow", environmentId: "prod" }),
    });
    expect(executed.success).toBe(false);
    expect(sim.problems()).toHaveLength(0);
  });

  it("the config schema rejects an empty title and an unknown severity", () => {
    expect(openProblemConfigSchema.safeParse({ title: "" }).success).toBe(false);
    expect(openProblemConfigSchema.safeParse({ title: "x", severity: "fatal" }).success).toBe(false);
    expect(closeProblemConfigSchema.safeParse({ recoveryMinutes: -1 }).success).toBe(false);
  });

  it("derives one key per system and environment, or 'default'", () => {
    expect(deriveAutomationProblemKey({})).toBe("default");
    expect(deriveAutomationProblemKey({ key: "  " , systemId: "s" })).toBe("system:s");
    expect(deriveAutomationProblemKey({ key: "db", systemId: "s" })).toBe("db");
    expect(deriveAutomationProblemKey({ systemId: "s", environmentId: "e" })).toBe("system:s:e");
  });

  it("is readable through the automation's read access, not the system's", () => {
    const key = { automationId: "auto-1", key: "db", systemId: "sys-1", environmentId: null };
    expect(
      canReadProblemOfKind({
        kind: automationProblem,
        key,
        facts: staticGateFacts({
          scopes: [{ resourceType: automationResourceTypes.automation, scope: { kind: "ids", ids: ["auto-1"] } }],
        }),
      }),
    ).toBe(true);
    expect(canReadProblemOfKind({ kind: automationProblem, key, facts: staticGateFacts({}) })).toBe(false);
  });
});
