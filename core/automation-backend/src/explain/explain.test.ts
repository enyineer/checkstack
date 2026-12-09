import { describe, expect, it } from "bun:test";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import type {
  AutomationDefinition,
  AutomationRun,
  AutomationRunStep,
} from "@checkstack/automation-common";
import { explainFilter, splitTopLevelAnd } from "./explain-filter";
import { suggestFix } from "./fix-hints";
import { explainRun } from "./explain-run";
import { checkEvent } from "./check-event";
import { exampleScopeFromRun, redactSensitive } from "./example-scope";

const filters = createDefaultFilterRegistry();
const scopeOf = (payload: Record<string, unknown>) => ({
  trigger: { id: "t", event: "incident.created", payload },
  artifacts: {},
  variables: {},
});

describe("splitTopLevelAnd", () => {
  it("splits on top-level && only", () => {
    expect(
      splitTopLevelAnd('a == "x && y" && (b || c) && d > 1'),
    ).toEqual(['a == "x && y"', "(b || c)", "d > 1"]);
  });
});

describe("explainFilter", () => {
  it("reports the actual value of the failing part", () => {
    const result = explainFilter({
      filter:
        'trigger.payload.severity == "high" && trigger.payload.open == true',
      scope: scopeOf({ severity: "low", open: true }),
      filters,
    });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]).toMatchObject({
      passed: false,
      actual: '"low"',
    });
    expect(result.clauses[1]?.passed).toBe(true);
  });

  it("reports an unset field and an unparseable filter", () => {
    const missing = explainFilter({
      filter: 'trigger.payload.nope == "x"',
      scope: scopeOf({}),
      filters,
    });
    expect(missing.clauses[0]?.actual).toBe("(not set)");
    const broken = explainFilter({
      filter: "trigger.payload.a ==",
      scope: scopeOf({}),
      filters,
    });
    expect(broken.passed).toBeUndefined();
    expect(broken.error).toBeTruthy();
  });
});

describe("suggestFix", () => {
  it("recognises common failures and ignores unknown ones", () => {
    expect(suggestFix({ error: "HTTP 403 Forbidden" })?.reason).toContain(
      "refused the credentials",
    );
    expect(suggestFix({ error: "ECONNREFUSED 10.0.0.1:443" })).toBeDefined();
    expect(
      suggestFix({ error: "Service account \"x\" is not permitted to run \"a.b\": missing access rule(s) r" })?.suggestion,
    ).toContain("access rule");
    expect(suggestFix({ error: "something odd happened" })).toBeUndefined();
  });
});

const definition = {
  name: "n",
  triggers: [
    { id: "created", event: "incident.created", filter: 'trigger.payload.severity == "high"' },
  ],
  conditions: ['trigger.payload.open == true'],
  actions: [{ id: "guard", condition: 'trigger.payload.severity == "critical"' }],
  mode: "single",
  concurrency_scope: "automation",
  max_runs: 10,
} as unknown as AutomationDefinition;

const run = {
  id: "r1",
  automationId: "a1",
  triggerId: "created",
  triggerEventId: "incident.created",
  triggerPayload: { severity: "high", open: true },
  contextKey: null,
  status: "failed",
  startedAt: new Date("2026-01-01T00:00:00Z"),
} as AutomationRun;

const step = (over: Partial<AutomationRunStep>): AutomationRunStep =>
  ({
    id: "s",
    runId: "r1",
    actionPath: "actions[0]",
    actionId: null,
    actionKind: "action",
    providerActionId: "jira.create",
    status: "success",
    attempts: 1,
    startedAt: new Date(),
    ...over,
  }) as AutomationRunStep;

const displayName = ({ id }: { kind: "trigger" | "action"; id: string }) =>
  `Name of ${id}`;

describe("explainRun", () => {
  it("explains a failed step with a reason and a suggestion", () => {
    const result = explainRun({
      run,
      steps: [
        step({ status: "failed", errorMessage: "HTTP 404 not found" }),
      ],
      definition,
      artifacts: {},
      filters,
      displayName,
    });
    expect(result.verdict).toBe("failed");
    expect(result.headline).toContain("Name of jira.create");
    const failed = result.items.find((i) => i.tone === "error");
    expect(failed?.suggestion).toContain("id, key or URL");
    expect(result.items[0]?.title).toContain("Name of incident.created");
    expect(result.items.some((i) => i.kind === "filter" && i.tone === "ok")).toBe(true);
  });

  it("shows the actual values when a condition step stopped the run", () => {
    const result = explainRun({
      run: { ...run, status: "success" },
      steps: [
        step({
          actionId: "guard",
          actionKind: "condition",
          providerActionId: null,
          status: "failed",
          errorMessage: "condition gate failed",
        }),
      ],
      definition,
      artifacts: {},
      filters,
      displayName,
    });
    const gate = result.items.find((i) => i.title.includes("stopped the run"));
    expect(gate?.tone).toBe("warn");
    expect(gate?.clauses?.[0]).toMatchObject({ passed: false, actual: '"high"' });
  });
});

describe("checkEvent", () => {
  const base = {
    definition,
    filters,
    getTrigger: () => undefined,
    source: "provided" as const,
  };

  it("says an event matches", () => {
    const result = checkEvent({
      ...base,
      payload: { severity: "high", open: true },
    });
    expect(result.wouldFire).toBe(true);
    expect(result.triggers[0]?.matched).toBe(true);
  });

  it("explains a filter mismatch with the actual value", () => {
    const result = checkEvent({
      ...base,
      payload: { severity: "low", open: true },
    });
    expect(result.wouldFire).toBe(false);
    const filter = result.triggers[0]?.items.find((i) => i.kind === "filter");
    expect(filter?.clauses?.[0]).toMatchObject({ passed: false, actual: '"low"' });
  });

  it("explains a failing pre-run condition after a matching trigger", () => {
    const result = checkEvent({
      ...base,
      payload: { severity: "high", open: false },
    });
    expect(result.triggers[0]?.matched).toBe(true);
    expect(result.wouldFire).toBe(false);
    expect(result.conditions[0]?.title).toContain("does not hold");
    expect(result.headline).toContain("condition");
  });

  it("reports an unknown trigger id", () => {
    const result = checkEvent({ ...base, triggerId: "nope", payload: {} });
    expect(result.wouldFire).toBe(false);
    expect(result.triggers).toHaveLength(0);
  });
});

describe("example values", () => {
  it("redacts sensitive keys at any depth", () => {
    expect(
      redactSensitive({
        value: { a: 1, apiKey: "k", nested: { Password: "p", list: [{ token: "t", ok: 1 }] } },
      }),
    ).toEqual({
      a: 1,
      apiKey: "[redacted]",
      nested: { Password: "[redacted]", list: [{ token: "[redacted]", ok: 1 }] },
    });
  });

  it("labels real data with the run time", () => {
    const result = exampleScopeFromRun({
      event: "e",
      payload: { secret: "x", id: 1 },
      artifacts: {},
      runAt: new Date("2026-01-01T00:00:00Z"),
    });
    expect(result.source).toBe("last-run");
    expect(result.trigger.payload).toEqual({ secret: "[redacted]", id: 1 });
    expect(result.runAt?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
});
