import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/common";
import { createMockLogger, stubRpcClient } from "@checkstack/test-utils-backend";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { measuredValueText, resolveStoredText, toStoredText } from "@checkstack/common";
import { canReadProblemOfKind, normalizeStory, staticGateFacts } from "@checkstack/problems-common";
import {
  automationAccess,
  automationProblem,
  automationProblemsAlertType,
  automationProblemMessages,
  automationResourceTypes,
  automationRunFailingProblem,
  deriveAutomationProblemKey,
} from "@checkstack/automation-common";
import {
  buildAutomationProblemDispatch,
  buildAutomationProblemStory,
  buildRunFailingDispatch,
  buildRunFailingStory,
  closeProblemConfigSchema,
  createCloseProblemAction,
  createOpenProblemAction,
  createRunFailingReporter,
  openProblemConfigSchema,
  problemArtifactSchema,
} from "./problems";

const ctx = {
  runAsAccess: fakeRunAsAccess(),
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
    const sim = createInMemoryProblems({ kind: automationRunFailingProblem, notify: async (context) =>
        void sent.push(buildRunFailingDispatch({ context, managerUserIds: ["manager-1"] })) });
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
    expect(sent[0]!.alertTypeId).toBe(automationProblemsAlertType.id);
    expect(sent[0]!.defaultFollowerUserIds).toEqual(["manager-1"]);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
    expect(sim.problems()[0]!.summary).toContain("HTTP 500: boom");
  });

  it("tells a known error in plain words, never as a system code", async () => {
    const { sim, report } = harness();
    await report({
      runId: "r1",
      automationId: "auto-1",
      status: "failed",
      errorMessage: "refusing to fetch hooks.acme.invalid: DNSException: getaddrinfo ENOTFOUND",
      triggerEventId: "x.y",
    });
    expect(sim.problems()[0]!.summary).toContain("Checkstack could not connect to the other app.");
    expect(sim.problems()[0]!.summary).not.toContain("ENOTFOUND");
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
    const sim = createInMemoryProblems({ kind: automationProblem, notify: async (context) => void sent.push(buildAutomationProblemDispatch({ context })) });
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
    expect(result.ok).toBe(true);
    const artifact = problemArtifactSchema.parse(result.artifact);
    expect(artifact.state).toBe("open");
    expect(artifact.href).toBe(`/problems/${artifact.problemId}`);
    expect(artifact.key).toBe("system:sys-1:prod");
    expect(artifact.kindId).toBe(automationProblem.id);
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
    expect(closed.ok).toBe(true);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual(["Down", "Resolved: Down"]);
    const again = await close.execute({ ...ctx, runId: "run-3", config: closeConfig({ systemId: "sys-1" }) });
    expect(again.ok).toBe(true);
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
    expect(plan.ok).toBe(true);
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
    expect(plan.ok).toBe(false);
    expect(plan.error).toContain("an environment needs a system");
    expect(plan.error).toContain("At most 50 facts");
    const executed = await open.execute({
      ...ctx,
      runId: "run-1",
      config: openConfig({ title: "Slow", environmentId: "prod" }),
    });
    expect(executed.ok).toBe(false);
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

describe("Automation failing story", () => {
  const sendSlack = toStoredText({ ref: automationProblemMessages.stepName, params: { name: "Send Slack message" } });
  const base = { automationId: "auto-1", automationName: "Page on-call for checkout", runId: "run-9", error: "HTTP 500: boom" };
  const failure = { failedStep: { path: "actions[2]", label: sendSlack }, consecutiveFailures: 3 };

  it("names the automation, how often it failed in a row and the failed step", () => {
    const story = normalizeStory({ story: buildRunFailingStory({ ...base, failure }) });
    expect(resolveStoredText(story.headline)).toBe(
      "Automation “Page on-call for checkout” failed 3 times in a row at step “Send Slack message”",
    );
    const group = story.findings[0]!;
    expect(resolveStoredText(group.symptom)).toBe("A step failed");
    const item = group.items[0]!;
    expect(item.id).toBe("actions[2]");
    expect(resolveStoredText(item.label)).toBe("Send Slack message");
    expect(item.state).toBe("failing");
    expect(item.facts.map((f) => [resolveStoredText(f.field), measuredValueText({ value: f.value })])).toEqual([
      ["Error", "HTTP 500: boom"],
      ["Failed runs in a row", "3"],
    ]);
  });

  it("covers a single failure and an unknown step", () => {
    const once = buildRunFailingStory({ ...base, failure: { ...failure, consecutiveFailures: 1 } });
    expect(resolveStoredText(once.headline)).toBe("Automation “Page on-call for checkout” failed at step “Send Slack message”");
    const noStep = buildRunFailingStory({ ...base, failure: null });
    expect(resolveStoredText(noStep.headline)).toBe("Automation “Page on-call for checkout” failed");
    expect(noStep.findings[0]!.items[0]!.id).toBe("run");
  });

  it("keeps the group id and the step item id across runs", () => {
    const a = buildRunFailingStory({ ...base, failure });
    const b = buildRunFailingStory({ ...base, runId: "run-10", failure: { ...failure, consecutiveFailures: 4 } });
    const ids = (s: typeof a) => s.findings.map((g) => [g.id, g.items.map((i) => i.id)]);
    expect(ids(a)).toEqual(ids(b));
  });

  it("links the automation, the run as the next step, and the automation again", () => {
    const { links } = buildRunFailingStory({ ...base, failure });
    expect(links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["automation", "automation", "auto-1", "subject"],
      ["automation", "run", "auto-1:run-9", "primary"],
      ["automation", "automation", "auto-1", "related"],
    ]);
    expect(resolveStoredText(links[1]!.label)).toBe("Open run");
  });

  it("stores the failed-step story on open and keeps it, unchanged, when the problem closes", async () => {
    const sim = createInMemoryProblems({ kind: automationRunFailingProblem });
    const report = createRunFailingReporter({
      handle: sim.handle,
      loadAutomationName,
      loadFailureContext: async () => failure,
      now: () => sim.date(),
    });
    await report({ runId: "r1", automationId: "auto-1", status: "failed", errorMessage: "x", triggerEventId: null });
    const failingHeadline = "Automation “Watch payments” failed 3 times in a row at step “Send Slack message”";
    expect(resolveStoredText(sim.snapshots()[0]!.story.headline)).toBe(failingHeadline);
    await report({ runId: "r2", automationId: "auto-1", status: "success", errorMessage: null, triggerEventId: null });
    await sim.advance(60 * 60_000);
    const closed = sim.snapshots()[0]!;
    expect(closed.state).toBe("closed");
    expect(resolveStoredText(closed.story.headline)).toBe(failingHeadline);
    expect(closed.story.findings[0]!.items[0]!.id).toBe("actions[2]");
  });

  it("a failing context loader only drops the step detail, never the report", async () => {
    const sim = createInMemoryProblems({ kind: automationRunFailingProblem });
    const report = createRunFailingReporter({
      handle: sim.handle,
      loadAutomationName,
      loadFailureContext: async () => {
        throw new Error("db down");
      },
    });
    await report({ runId: "r1", automationId: "auto-1", status: "failed", errorMessage: null, triggerEventId: null });
    expect(sim.problems()[0]!.state).toBe("open");
  });
});

describe("Automation problem story", () => {
  const base = {
    automationId: "auto-1",
    automationName: "Watch payments",
    runId: "run-1",
    title: "Payments database is slow",
    facts: { "latency ms": 840, region: "eu", healthy: false, note: null },
  };

  it("uses the user's title and turns the facts into one finding with readable names", () => {
    const story = normalizeStory({ story: buildAutomationProblemStory({ ...base, condition: "bad" }) });
    expect(resolveStoredText(story.headline)).toBe("Payments database is slow");
    const item = story.findings[0]!.items[0]!;
    expect(resolveStoredText(story.findings[0]!.symptom)).toBe("Reported by automation “Watch payments”");
    expect(item.facts.map((f) => [resolveStoredText(f.field), measuredValueText({ value: f.value })])).toEqual([
      ["latency ms", "840"],
      ["region", "eu"],
      ["healthy", "No"],
      ["note", "None"],
    ]);
    // Each fact name has its own key, so before/now match by name.
    expect(new Set(item.facts.map((f) => f.field.key)).size).toBe(4);
  });

  it("has no findings without facts, keeps ids stable and marks the item ok on close", () => {
    expect(buildAutomationProblemStory({ ...base, facts: {}, condition: "bad" }).findings).toEqual([]);
    const a = buildAutomationProblemStory({ ...base, condition: "bad" });
    const b = buildAutomationProblemStory({ ...base, runId: "run-2", condition: "clear" });
    expect(a.findings[0]!.id).toBe(b.findings[0]!.id);
    expect(a.findings[0]!.items[0]!.id).toBe(b.findings[0]!.items[0]!.id);
    expect(b.findings[0]!.items[0]!.state).toBe("ok");
  });

  it("links the automation and the run", () => {
    const { links } = buildAutomationProblemStory({ ...base, condition: "bad" });
    expect(links.map((l) => [l.kindId, l.resourceId, l.role])).toEqual([
      ["automation", "auto-1", "subject"],
      ["run", "auto-1:run-1", "primary"],
    ]);
  });

  it("the Open and Close steps send a story", async () => {
    const stories: string[] = [];
    const sim = createInMemoryProblems({ kind: automationProblem });
    const handle = {
      findActive: sim.handle.findActive,
      report: async (input: Parameters<typeof sim.handle.report>[0]) => {
        stories.push(resolveStoredText(input.story!.headline));
        return sim.handle.report(input);
      },
    };
    const open = createOpenProblemAction({ handle, loadAutomationName, now: () => sim.date() });
    const close = createCloseProblemAction({ handle, loadAutomationName, now: () => sim.date() });
    await open.execute({ ...ctx, runId: "run-1", config: openProblemConfigSchema.parse({ title: "Payments database is slow", systemId: "sys-1" }) });
    await close.execute({ ...ctx, runId: "run-2", config: closeProblemConfigSchema.parse({ systemId: "sys-1" }) });
    expect(stories).toEqual(["Payments database is slow", "Payments database is slow"]);
  });
});

describe("problems about a system need the service account's access to it", () => {
  const run = async (
    runAsAccess: ReturnType<typeof fakeRunAsAccess> | undefined,
    systemId: string | undefined = "sys-1",
  ) => {
    const sim = createInMemoryProblems({ kind: automationProblem, notify: async () => {} });
    const deps = { handle: sim.handle, loadAutomationName, now: () => sim.date() };
    const open = createOpenProblemAction(deps);
    const close = createCloseProblemAction(deps);
    const config = openProblemConfigSchema.parse({ title: "Slow", systemId, key: "k" });
    const closing = closeProblemConfigSchema.parse({ systemId, key: "k" });
    const context = { ...ctx, runAsAccess, runId: "run-1" };
    return [
      await open.dryRun!({ ...context, config }),
      await open.execute({ ...context, config }),
      await close.dryRun!({ ...context, config: closing }),
      await close.execute({ ...context, config: closing }),
    ].map((result) => result.ok);
  };

  it("opens and closes with a team role on the system", async () => {
    expect(
      await run(
        fakeRunAsAccess({ accessRules: [], roles: { "catalog.system:sys-1": "operate" } }),
      ),
    ).toEqual([true, true, true, true]);
  });

  it("refuses everybody else, but not a problem without a system", async () => {
    for (const access of [
      undefined,
      fakeRunAsAccess({ accessRules: ["catalog.system.read"] }),
      fakeRunAsAccess({ accessRules: [], roles: { "catalog.system:sys-2": "manage" } }),
    ]) {
      expect(await run(access)).toEqual([false, false, false, false]);
      expect(await run(access, "")).toEqual([true, true, true, true]);
    }
  });
});
