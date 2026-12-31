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
      actual: "low",
    });
    expect(result.clauses[1]?.passed).toBe(true);
  });

  it("names the system and the environment instead of showing their ids", () => {
    const id = "2eec25b9-b3cb-48bb-bf0d-60a38217fa3c";
    const names = ({ kind, id: asked }: { kind: string; id: string }) =>
      asked === id ? "Checkout API" : `${kind} ?`;
    const { clauses } = explainFilter({
      filter: `trigger.payload.systemIds[0] == "${id}" && trigger.payload.environmentId != "env-1"`,
      scope: scopeOf({ systemIds: [id], environmentId: "env-2" }),
      filters,
      names,
    });
    expect(clauses.map(({ expression, actual }) => ({ expression, actual }))).toEqual([
      { expression: "system is Checkout API", actual: "Checkout API" },
      { expression: "environment is not environment ?", actual: "environment ?" },
    ]);
    // What the author wrote stays available as the code.
    expect(clauses[0]?.code).toContain(id);

    const unnamed = explainFilter({
      filter: `trigger.payload.systemId == "${id}"`,
      scope: scopeOf({ systemId: id }),
      filters,
    }).clauses[0];
    expect(`${unnamed?.expression} ${unnamed?.actual}`).not.toContain(id);
  });

  it("reports an unset field and an unparseable filter", () => {
    const missing = explainFilter({
      filter: 'trigger.payload.nope == "x"',
      scope: scopeOf({}),
      filters,
    });
    expect(missing.clauses[0]?.actual).toBe("empty");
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
  it("recognizes common failures and ignores unknown ones", () => {
    expect(suggestFix({ error: "HTTP 403 Forbidden" })?.reason).toContain(
      "did not accept the sign-in",
    );
    expect(suggestFix({ error: "ECONNREFUSED 10.0.0.1:443" })).toBeDefined();
    expect(
      suggestFix({ error: "Service account \"x\" is not permitted to run \"a.b\": missing access rule(s) r" })?.suggestion,
    ).toContain("a role that allows it");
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
  failedSteps: 1,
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
    expect(failed?.suggestion).toContain("what it points at");
    expect(result.items[0]?.title).toBe('Started by "Name of incident.created"');
    expect(failed?.error).toBe("HTTP 404 not found");
    expect(result.items.some((i) => i.kind === "filter" && i.tone === "ok")).toBe(true);
  });

  it("does not say a waiting run was started", () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const explanation = (status: "pending" | "cancelled") =>
      explainRun({
        run: { ...run, status, queuedAt: at, startedAt: at },
        steps: [],
        definition,
        artifacts: {},
        filters,
        displayName,
      });
    for (const status of ["pending", "cancelled"] as const) {
      const [trigger] = explanation(status).items;
      expect(trigger?.title).toBe('Queued by "Name of incident.created"');
      expect(JSON.stringify(trigger?.detail)).toContain("The event arrived at ");
    }
    expect(explanation("cancelled").headline).toBe("The run was canceled before it started.");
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
    const gate = result.items.find((i) => String(i.title).includes("ended the run"));
    expect(gate?.tone).toBe("warn");
    expect(gate?.clauses?.[0]).toMatchObject({ passed: false, actual: "high" });
  });

  it("explains a structured condition step clause by clause, at the step's time", () => {
    const structured = {
      ...definition,
      actions: [
        {
          id: "outer",
          sequence: [
            {
              id: "guard",
              condition: {
                and: [
                  { numeric_state: { value: "trigger.payload.count", above: 5 } },
                  { time: { weekday: [1, 2, 3, 4, 5] } },
                ],
              },
            },
          ],
        },
      ],
    } as unknown as AutomationDefinition;
    const result = explainRun({
      run: { ...run, status: "success", triggerPayload: { severity: "high", count: 3 } },
      steps: [
        step({
          actionPath: "actions[0].sequence[0]",
          actionId: "guard",
          actionKind: "condition",
          providerActionId: null,
          status: "failed",
          errorMessage: "condition gate failed",
          // A Saturday.
          startedAt: new Date("2026-01-03T12:00:00Z"),
        }),
      ],
      definition: structured,
      artifacts: {},
      filters,
      displayName,
    });
    const gate = result.items.find((i) => String(i.title).includes("ended the run"));
    expect(gate?.clauses?.map((c) => [c.depth, c.passed, c.actual])).toEqual([
      [0, false, "0 of 2"],
      [1, false, "3"],
      [1, false, "Sat 12:00 (UTC)"],
    ]);
    expect(gate?.clauses?.[2]?.detail).toEqual([
      "Checked at ",
      { time: new Date("2026-01-03T12:00:00Z") },
      ". This day of the week is not one of them.",
    ]);
  });
});

describe("explainRun: a run that went on after a failed step", () => {
  const explainSteps = (steps: AutomationRunStep[]) =>
    explainRun({
      run: { ...run, status: "success", failedSteps: 0, subject: { systems: ["s1"] } },
      steps,
      definition,
      artifacts: {},
      filters,
      displayName,
      names: () => "Orders API",
    });

  it("never says it succeeded, and names the step", () => {
    const result = explainSteps([
      step({ actionPath: "actions[0]", status: "failed", errorMessage: "HTTP 401" }),
      step({ actionPath: "actions[1]", status: "success" }),
      step({ actionPath: "actions[2]", status: "skipped", errorMessage: "disabled" }),
    ]);
    expect(result.verdict).toBe("finished_with_errors");
    expect(result.headline).toBe(
      "The run finished, but 1 step failed: Name of jira.create. 1 step worked, 1 was skipped.",
    );
    expect(result.items.at(-1)).toMatchObject({ tone: "info", detail: "This step is switched off." });
  });

  it("says that nothing failed only when nothing failed", () => {
    const result = explainSteps([step({ status: "success" })]);
    expect(result.verdict).toBe("succeeded");
    expect(result.headline).toBe("The run finished and nothing failed. 1 step worked.");
    expect(result.items[0]?.title).toBe('Started by "Name of incident.created" for Orders API');
  });

  it("says a condition ended the run, not that it failed", () => {
    const result = explainSteps([
      step({ status: "failed", actionKind: "condition", providerActionId: null, errorMessage: "condition gate failed" }),
    ]);
    expect(result.verdict).toBe("succeeded");
    expect(result.headline).toContain("a condition was not met. This is not an error.");
  });
});

describe("explainRun with the run's state", () => {
  const guarded = {
    ...definition,
    actions: [
      {
        id: "guard",
        condition: {
          and: [
            { state: { entity: "sys-1", status: "unhealthy", for: { minutes: 5 } } },
            'variables.ticket == "OPS-1"',
          ],
        },
      },
    ],
  } as unknown as AutomationDefinition;
  const gateStep = step({
    actionId: "guard",
    actionKind: "condition",
    providerActionId: null,
    status: "failed",
    errorMessage: "condition gate failed",
  });
  const gateOf = (state: Parameters<typeof explainRun>[0]["state"]) =>
    explainRun({
      run: { ...run, status: "success" },
      steps: [gateStep],
      definition: guarded,
      artifacts: {},
      filters,
      displayName,
      state,
    }).items.find((i) => String(i.title).includes("ended the run"));

  it("reads health and variables from the run's saved scope", () => {
    const gate = gateOf({
      source: "run-snapshot",
      values: {
        variables: { ticket: "OPS-2" },
        health: { systems: { "sys-1": { status: "unhealthy", in_status_for_ms: 600_000 } } },
      },
    });
    const [, held, ticket] = gate?.clauses ?? [];
    expect(held).toMatchObject({ passed: true, actual: "unhealthy for 10 min" });
    expect(held?.detail).toContain("the values the run saw");
    expect(ticket).toMatchObject({ passed: false, actual: "OPS-2" });
  });

  it("says when health was read live because the saved scope is gone", () => {
    const gate = gateOf({
      source: "live",
      values: { health: { systems: { "sys-1": { status: "degraded", in_status_for_ms: 0 } } } },
    });
    expect(gate?.clauses?.[1]).toMatchObject({ passed: false, actual: "degraded for 0 s" });
    expect(gate?.clauses?.[1]?.detail).toContain("This is the health now.");
  });

  it("explains a finished run with the values the step recorded", () => {
    const result = explainRun({
      run: { ...run, status: "success" },
      steps: [
        step({
          ...gateStep,
          resultPayload: {
            conditionRead: {
              evaluatedAt: "2026-01-05T10:00:00.000Z",
              values: {
                variables: { ticket: "OPS-3" },
                health: { systems: { "sys-1": { status: "unhealthy", in_status_for_ms: 900_000 } } },
              },
            },
          },
        }),
      ],
      definition: guarded,
      artifacts: {},
      filters,
      displayName,
      // A live read that disagrees: the recorded values must win.
      state: {
        source: "live",
        values: { health: { systems: { "sys-1": { status: "healthy", in_status_for_ms: 0 } } } },
      },
    });
    const gate = result.items.find((i) => String(i.title).includes("ended the run"));
    const [, held, ticket] = gate?.clauses ?? [];
    expect(held).toMatchObject({ passed: true, actual: "unhealthy for 15 min" });
    expect(held?.detail).toContain("the values the step saw");
    expect(ticket).toMatchObject({ passed: false, actual: "OPS-3" });
  });

  it("falls back to the run's state for an old step without recorded values", () => {
    const gate = gateOf({
      source: "live",
      values: { health: { systems: { "sys-1": { status: "unhealthy", in_status_for_ms: 600_000 } } } },
    });
    expect(gate?.clauses?.[1]?.detail).toContain("This is the health now.");
  });

  it("flags recorded values that no longer reproduce the stop (redacted)", () => {
    const result = explainRun({
      run: { ...run, status: "success" },
      steps: [
        step({
          ...gateStep,
          resultPayload: {
            conditionRead: { evaluatedAt: "2026-01-05T10:00:00.000Z", values: { variables: { apiToken: "[redacted]" } } },
          },
        }),
      ],
      definition: {
        ...definition,
        actions: [{ id: "guard", condition: 'variables.apiToken != "s3cr3t"' }],
      } as unknown as AutomationDefinition,
      artifacts: {},
      filters,
      displayName,
    });
    const gate = result.items.find((i) => String(i.title).includes("ended the run"));
    expect(gate?.clauses?.[0]?.actual).toBe("[redacted]");
    expect(gate?.detail).toContain("probably hidden as a secret");
  });

  it("calls out a time window edge that fell while the step ran", () => {
    const result = explainRun({
      run: { ...run, status: "success" },
      steps: [
        step({
          ...gateStep,
          startedAt: new Date("2026-01-05T16:59:59.900Z"),
          finishedAt: new Date("2026-01-05T17:00:00.100Z"),
        }),
      ],
      definition: {
        ...definition,
        actions: [{ id: "guard", condition: { time: { before: "17:00" } } }],
      } as unknown as AutomationDefinition,
      artifacts: {},
      filters,
      displayName,
    });
    const clause = result.items.find((i) => String(i.title).includes("ended the run"))?.clauses?.[0];
    expect(clause?.passed).toBe(true);
    expect(JSON.stringify(clause?.detail)).toContain("This time ended while the step ran");
  });
});

describe("checkEvent", () => {
  const base = {
    definition,
    filters,
    getTrigger: () => undefined,
    source: "provided" as const,
  };

  it("says an event matches", async () => {
    const result = await checkEvent({
      ...base,
      payload: { severity: "high", open: true },
    });
    expect(result.wouldFire).toBe(true);
    expect(result.triggers[0]?.matched).toBe(true);
  });

  it("explains a filter mismatch with the actual value", async () => {
    const result = await checkEvent({
      ...base,
      payload: { severity: "low", open: true },
    });
    expect(result.wouldFire).toBe(false);
    const filter = result.triggers[0]?.items.find((i) => i.kind === "filter");
    expect(filter?.clauses?.[0]).toMatchObject({ passed: false, actual: "low" });
  });

  it("says when the service account may not read the event", async () => {
    const trigger = definition.triggers[0]!;
    const result = await checkEvent({
      ...base,
      payload: { severity: "high", open: true },
      readProblems: new Map([[trigger.id ?? trigger.event, ["No access to it."]]]),
    });
    expect(result.wouldFire).toBe(false);
    expect(result.triggers[0]?.items).toContainEqual(
      expect.objectContaining({ tone: "error", detail: "No access to it." }),
    );
  });

  it("explains a failing pre-run condition after a matching trigger", async () => {
    const result = await checkEvent({
      ...base,
      payload: { severity: "high", open: false },
    });
    expect(result.triggers[0]?.matched).toBe(true);
    expect(result.wouldFire).toBe(false);
    expect(result.conditions[0]?.title).toContain("is not met");
    expect(result.headline).toContain("condition");
  });

  it("explains a structured pre-run condition with the actual values", async () => {
    const result = await checkEvent({
      ...base,
      definition: {
        ...definition,
        conditions: [
          {
            or: [
              { numeric_state: { value: "trigger.payload.count", above: 10 } },
              { state: { entity: "sys-1", status: "unhealthy" } },
            ],
          },
        ],
      } as unknown as AutomationDefinition,
      payload: { severity: "high", count: 4 },
    });
    expect(result.wouldFire).toBe(false);
    const condition = result.conditions[0];
    expect(condition?.title).toBe("Condition 1 is not met");
    expect(condition?.clauses?.map((c) => [c.depth, c.expression, c.actual])).toEqual([
      [0, "At least one of these", "0 of 2"],
      [1, "count is above 10", "4"],
      [1, "a system you cannot see is unhealthy", "no data"],
    ]);
  });

  it("evaluates a state condition against the health dispatch would read", async () => {
    const result = await checkEvent({
      ...base,
      definition: {
        ...definition,
        conditions: [{ state: { entity: "sys-1", status: "unhealthy" } }],
      } as unknown as AutomationDefinition,
      payload: { severity: "high" },
      state: {
        source: "live",
        values: { health: { systems: { "sys-1": { status: "unhealthy", in_status_for_ms: 60_000 } } } },
      },
    });
    expect(result.wouldFire).toBe(true);
    expect(result.conditions[0]?.clauses?.[0]).toMatchObject({ passed: true, actual: "unhealthy for 1 min" });
    expect(result.conditions[0]?.clauses?.[0]?.detail).toContain("This is the health now.");
  });

  it("checks a time condition at the time a recorded event happened", async () => {
    const result = await checkEvent({
      ...base,
      source: "run",
      eventAt: new Date("2026-01-04T09:00:00Z"),
      definition: {
        ...definition,
        conditions: [{ time: { weekday: [0] } }],
      } as unknown as AutomationDefinition,
      payload: { severity: "high" },
    });
    expect(result.conditions[0]?.tone).toBe("ok");
    expect(result.conditions[0]?.clauses?.[0]).toMatchObject({ actual: "Sun 09:00 (UTC)" });
    expect(result.conditions[0]?.clauses?.[0]?.detail).toEqual([
      "Checked at ",
      { time: new Date("2026-01-04T09:00:00Z") },
      ".",
    ]);
  });

  it("reports an unknown trigger id", async () => {
    const result = await checkEvent({ ...base, triggerId: "nope", payload: {} });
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
