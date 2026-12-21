import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned, type Logger } from "@checkstack/backend-api";
import { definePluginMetadata, testPluginMetadata } from "@checkstack/common";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import {
  AutomationDefinitionSchema,
  type Condition,
  type OutcomeCondition,
} from "@checkstack/automation-common";
import { evaluateCondition } from "../dispatch/condition";
import {
  readConditionRecord,
  trackScopeReads,
  traceFailedCondition,
  CONDITION_READ_KEY,
} from "../dispatch/condition-reads";
import { enrichScopeWithOutcomes } from "../dispatch/state-scope";
import type { EntityKindResolver } from "../dispatch/state-scope";
import { explainCondition } from "../explain/explain-condition";
import { createOutcomeRegistry } from "./outcome-registry";
import type { StateOutcomeSpec } from "@checkstack/automation-backend-api";
import { fakeReader, lookupOf, sampleCatalog } from "./fake-target-providers";
import {
  collectOutcomeConditions,
  MAX_OUTCOME_CONDITION_INSTANCES,
  outcomeConditionKey,
  type OutcomeConditionBody,
  type OutcomeConditionSnapshot,
} from "./outcome-conditions";
import {
  inspectOutcomeCondition,
  OutcomeConditionUnavailableError,
} from "./outcome-condition-inspect";
import { entityKind } from "@checkstack/common";

const filters = createDefaultFilterRegistry();
const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

const NOW = new Date("2026-01-06T12:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

type MaintState = { active: boolean; since?: string };

function maintenanceOutcome(
  overrides: Partial<StateOutcomeSpec<MaintState, { minMinutes: number }>> = {},
): StateOutcomeSpec<MaintState, { minMinutes: number }> {
  return {
    id: "system_in_maintenance",
    shape: "state",
    domain: "maintenance",
    label: "Maintenance starts",
    conditionLabel: "System is in maintenance",
    entityKind: entityKind("maint"),
    targetDimensions: ["systems", "groups", "environments", "teams"],
    params: new Versioned({
      version: 1,
      schema: z.object({
        minMinutes: z.number().int().min(0).max(1440).default(0).describe("Minimum minutes."),
      }),
    }),
    holds: ({ state }) => state.active === true,
    heldSince: async ({ state }) => (state.since ? new Date(state.since) : undefined),
    anchor: ({ entityId }) => ({ systemIds: [entityId] }),
    instancesFor: async ({ systemIds }) => [...systemIds],
    ...overrides,
  };
}

function setup({
  readable,
  spec = maintenanceOutcome(),
  states = {},
}: {
  readable?: ReadonlySet<string>;
  spec?: StateOutcomeSpec<MaintState, { minMinutes: number }>;
  states?: Record<string, MaintState>;
} = {}) {
  const registry = createOutcomeRegistry();
  registry.register(spec, definePluginMetadata(testPluginMetadata({ pluginId: "maint" })));
  const catalog = sampleCatalog({ readable });
  const targets = lookupOf(Object.values(catalog));
  const rows = new Map<string, MaintState>(Object.entries(states));
  const readCalls: number[] = [];
  const resolver: EntityKindResolver = async (ids) => {
    readCalls.push(ids.length);
    const out: Record<string, Record<string, unknown>> = {};
    for (const id of ids) {
      const row = rows.get(id);
      if (row) out[id] = row;
    }
    return out;
  };
  const entityResolverFor = (kind: string) => (kind === "maint" ? resolver : undefined);
  const enrich = async ({
    conditions,
    reader = fakeReader,
    scope = {},
  }: {
    conditions: OutcomeConditionBody[];
    /** `null`: no run-as reader. */
    reader?: typeof fakeReader | null;
    scope?: Record<string, unknown>;
  }) =>
    enrichScopeWithOutcomes({
      scope,
      logger,
      conditions,
      outcomeDeps: { outcomes: registry, targets },
      reader: async () => reader ?? undefined,
      entityResolverFor,
      now: NOW,
    });
  return { registry, targets, rows, readCalls, enrich, catalog };
}

const body = (overrides: Partial<OutcomeConditionBody> = {}): OutcomeConditionBody => ({
  id: "maint.system_in_maintenance",
  target: { groups: ["g_pay"] },
  match: "any",
  ...overrides,
});

const cond = (overrides: Partial<OutcomeConditionBody> = {}): OutcomeCondition => ({
  outcome: body(overrides),
});

const evaluate = (condition: Condition, scope: Record<string, unknown>, now = NOW) =>
  evaluateCondition(condition, scope, filters, { now });

const snapshotOf = (scope: Record<string, unknown>, b: OutcomeConditionBody) =>
  (scope.outcomes as Record<string, OutcomeConditionSnapshot>)[outcomeConditionKey(b)]!;

describe("outcome condition: any / all", () => {
  it("any passes when at least one member holds", async () => {
    const { enrich } = setup({
      states: { s1: { active: false }, s2: { active: true }, s3: { active: false } },
    });
    const scope = await enrich({ conditions: [body()] });
    expect(evaluate(cond(), scope)).toBe(true);
    expect(snapshotOf(scope, body())).toMatchObject({ total: 3, holdingCount: 1 });
  });

  it("any fails when no member holds", async () => {
    const { enrich } = setup({
      states: { s1: { active: false }, s2: { active: false }, s3: { active: false } },
    });
    const scope = await enrich({ conditions: [body()] });
    expect(evaluate(cond(), scope)).toBe(false);
  });

  it("all passes only when every member holds", async () => {
    const all = setup({
      states: { s1: { active: true }, s2: { active: true }, s3: { active: true } },
    });
    const scope = await all.enrich({ conditions: [body({ match: "all" })] });
    expect(evaluate(cond({ match: "all" }), scope)).toBe(true);

    const some = setup({
      states: { s1: { active: true }, s2: { active: false }, s3: { active: true } },
    });
    const scope2 = await some.enrich({ conditions: [body({ match: "all" })] });
    expect(evaluate(cond({ match: "all" }), scope2)).toBe(false);
  });

  it("an empty member set fails both any and all", async () => {
    // s1 is targeted but has no state row: it is not a member.
    const { enrich } = setup({ states: {} });
    const b = body({ target: { systems: ["s1"] } });
    const scope = await enrich({ conditions: [b, { ...b, match: "all" }] });
    expect(snapshotOf(scope, b)).toMatchObject({ total: 0, missingCount: 1 });
    expect(evaluate({ outcome: b }, scope)).toBe(false);
    expect(evaluate({ outcome: { ...b, match: "all" } }, scope)).toBe(false);
  });

  it("not inverts a resolved verdict", async () => {
    const { enrich } = setup({
      states: { s1: { active: false }, s2: { active: false }, s3: { active: false } },
    });
    const scope = await enrich({ conditions: [body()] });
    expect(evaluate({ not: cond() }, scope)).toBe(true);
    expect(evaluate({ and: ["true", { not: cond() }] }, scope)).toBe(true);
  });
});

describe("outcome condition: for (heldSince)", () => {
  const states = {
    s1: { active: true, since: minutesAgo(10) },
    s2: { active: true, since: minutesAgo(2) },
    s3: { active: true },
  };

  it("any honours for: one member held long enough", async () => {
    const { enrich } = setup({ states });
    const b = body({ for: { minutes: 5 } });
    const scope = await enrich({ conditions: [b] });
    expect(evaluate({ outcome: b }, scope)).toBe(true);
    const tooLong = body({ for: { minutes: 30 } });
    const scope2 = await enrich({ conditions: [tooLong] });
    expect(evaluate({ outcome: tooLong }, scope2)).toBe(false);
  });

  it("all fails while a member held too briefly or since an unknown time", async () => {
    const { enrich } = setup({ states });
    const b = body({ match: "all", for: { minutes: 5 } });
    const scope = await enrich({ conditions: [b] });
    const inspection = inspectOutcomeCondition({ outcome: b }, scope, NOW);
    expect(inspection.passed).toBe(false);
    expect(inspection.satisfiedCount).toBe(1);
    expect(inspection.failing.map((m) => [m.id, m.reason])).toEqual([
      ["s3", "since-unknown"],
      ["s2", "too-short"],
    ]);
  });

  it("measures for against the evaluation clock, not the read time", async () => {
    const { enrich } = setup({
      states: { s1: { active: true, since: minutesAgo(4) } },
    });
    const b = body({ target: { systems: ["s1"] }, for: { minutes: 5 } });
    const scope = await enrich({ conditions: [b] });
    expect(evaluate({ outcome: b }, scope, NOW)).toBe(false);
    expect(evaluate({ outcome: b }, scope, new Date(NOW.getTime() + 2 * 60_000))).toBe(true);
  });

  it("fails closed when the outcome cannot say since when it holds", async () => {
    const { enrich } = setup({
      spec: maintenanceOutcome({ heldSince: undefined }),
      states: { s1: { active: true } },
    });
    const b = body({ for: { minutes: 5 } });
    const scope = await enrich({ conditions: [b] });
    expect(() => evaluate({ outcome: b }, scope)).toThrow(OutcomeConditionUnavailableError);
    expect(() => evaluate({ not: { outcome: b } }, scope)).toThrow(/since when/);
  });
});

describe("outcome condition: membership and visibility", () => {
  it("leaves out members the run-as reader cannot read", async () => {
    const { enrich } = setup({
      readable: new Set(["s1", "s2", "g_pay"]),
      states: { s1: { active: true }, s2: { active: true }, s3: { active: false } },
    });
    const b = body({ match: "all" });
    const scope = await enrich({ conditions: [b] });
    expect(snapshotOf(scope, b)).toMatchObject({
      total: 2,
      holdingCount: 2,
      hiddenSystemCount: 1,
    });
    expect(evaluate({ outcome: b }, scope)).toBe(true);
  });

  it("fails closed without a run-as reader", async () => {
    const { enrich } = setup({ states: { s1: { active: true } } });
    const scope = await enrich({ conditions: [body()], reader: null });
    expect(() => evaluate(cond(), scope)).toThrow(/run-as service account/);
  });

  it("fails closed for an unknown outcome and for a missing snapshot", async () => {
    const { enrich } = setup();
    const unknown = body({ id: "nope.nothing" });
    const scope = await enrich({ conditions: [unknown] });
    expect(() => evaluate({ outcome: unknown }, scope)).toThrow(/Unknown outcome/);
    expect(() => evaluate(cond(), {})).toThrow(/was not read/);
  });

  it("fails closed for a dimension the outcome does not accept", async () => {
    const { enrich } = setup({
      spec: maintenanceOutcome({ targetDimensions: ["systems"] }),
      states: { s1: { active: true } },
    });
    const scope = await enrich({ conditions: [body()] });
    expect(() => evaluate(cond(), scope)).toThrow(/cannot be targeted by groups/);
  });

  it("reads state in chunks of 200 and caps the instance count", async () => {
    const many = Array.from({ length: 450 }, (_, i) => `i${i}`);
    const { enrich, readCalls } = setup({
      spec: maintenanceOutcome({ instancesFor: async () => many }),
      states: Object.fromEntries(many.map((id) => [id, { active: true }])),
    });
    const scope = await enrich({ conditions: [body({ match: "all" })] });
    expect(readCalls).toEqual([200, 200, 50]);
    expect(evaluate(cond({ match: "all" }), scope)).toBe(true);

    const tooMany = Array.from({ length: MAX_OUTCOME_CONDITION_INSTANCES + 1 }, (_, i) => `i${i}`);
    const capped = setup({ spec: maintenanceOutcome({ instancesFor: async () => tooMany }) });
    const scope2 = await capped.enrich({ conditions: [body()] });
    expect(() => evaluate(cond(), scope2)).toThrow(/Narrow the target/);
  });

  it("shares one snapshot per outcome, target and config", () => {
    const a = body({ target: { groups: ["g_pay"], systems: ["s5", "s4"] } });
    const b = body({ target: { systems: ["s4", "s5"], groups: ["g_pay"] }, match: "all" });
    const c = body({ config: { minMinutes: 5 } });
    expect(outcomeConditionKey(a)).toBe(outcomeConditionKey(b));
    expect(outcomeConditionKey(a)).not.toBe(outcomeConditionKey(c));
  });

  it("finds every outcome condition in a definition", () => {
    const o = cond();
    const definition = AutomationDefinitionSchema.parse({
      name: "T",
      triggers: [{ event: "a.b" }],
      conditions: [o, { and: ["true", { not: o }] }],
      actions: [
        {
          choose: [{ when: { or: [o] }, sequence: [{ condition: o }] }],
          else: [{ wait_until: { condition: o } }],
        },
        { repeat: { count: 2, sequence: [{ condition: o }] } },
        { parallel: [{ sequence: [{ condition: o }] }] },
      ],
    });
    expect(collectOutcomeConditions(definition).map((f) => f.path)).toEqual([
      ["conditions", 0, "outcome"],
      ["conditions", 1, "and", 1, "not", "outcome"],
      ["actions", 0, "choose", 0, "when", "or", 0, "outcome"],
      ["actions", 0, "choose", 0, "sequence", 0, "condition", "outcome"],
      ["actions", 0, "else", 0, "wait_until", "condition", "outcome"],
      ["actions", 1, "repeat", "sequence", 0, "condition", "outcome"],
      ["actions", 2, "parallel", 0, "sequence", 0, "condition", "outcome"],
    ]);
  });
});

describe("outcome condition: explanation", () => {
  it("says how many hold, lists failing members with their state and the membership", async () => {
    const { enrich } = setup({
      states: { s1: { active: false }, s2: { active: true }, s3: { active: true } },
    });
    const b = body({ match: "all" });
    const scope = await enrich({ conditions: [b] });
    const result = explainCondition({
      condition: { outcome: b },
      scope,
      filters,
      clock: { now: NOW, label: "now" },
    });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]).toMatchObject({
      expression: "System is in maintenance (maint.system_in_maintenance): every targeted system",
      passed: false,
      actual: "2 of 3 hold; match all",
      expected: "3 of 3",
      depth: 0,
    });
    expect(result.clauses[0]?.detail).toContain("Include group Payments: 3 systems.");
    expect(result.clauses[1]).toMatchObject({
      expression: "System s1 (s1)",
      passed: false,
      actual: '{"active":false}',
      depth: 1,
    });
  });

  it("reports an unevaluable outcome with its reason", async () => {
    const { enrich } = setup();
    const unknown = body({ id: "nope.nothing" });
    const scope = await enrich({ conditions: [unknown] });
    const result = explainCondition({
      condition: { not: { outcome: unknown } },
      scope,
      filters,
      clock: { now: NOW, label: "now" },
    });
    expect(result.passed).toBeUndefined();
    expect(result.error).toContain("Unknown outcome");
  });

  describe("parity with evaluateCondition", () => {
    const states = {
      s1: { active: true, since: minutesAgo(10) },
      s2: { active: false },
      s3: { active: true, since: minutesAgo(1) },
    };
    const cases: Array<[string, OutcomeConditionBody]> = [
      ["any pass", body()],
      ["all fail", body({ match: "all" })],
      ["any for pass", body({ for: { minutes: 5 } })],
      ["any for fail", body({ for: { minutes: 30 } })],
      ["all single pass", body({ match: "all", target: { systems: ["s1"] } })],
      ["empty", body({ target: { systems: ["s4"] } })],
    ];
    for (const [name, b] of cases) {
      it(name, async () => {
        const { enrich } = setup({ states });
        const scope = await enrich({ conditions: [b] });
        for (const condition of [{ outcome: b }, { not: { outcome: b } }] as Condition[]) {
          const expected = evaluate(condition, scope);
          const explained = explainCondition({
            condition,
            scope,
            filters,
            clock: { now: NOW, label: "now" },
          });
          expect(explained.passed).toBe(expected);
          expect(evaluate(condition, trackScopeReads(scope).view)).toBe(expected);
        }
      });
    }
  });
});

describe("outcome condition: recorded reads", () => {
  it("a failed guard records the outcome entry, and explains the same from it", async () => {
    const { enrich } = setup({
      states: { s1: { active: false }, s2: { active: false }, s3: { active: false } },
    });
    const b = body();
    const scope = await enrich({ conditions: [b] });
    const { record, mismatch } = traceFailedCondition({
      condition: { outcome: b },
      scope,
      filters,
      evaluatedAt: NOW,
    });
    expect(mismatch).toBeUndefined();
    const recorded = (record.values.outcomes as Record<string, OutcomeConditionSnapshot>)[
      outcomeConditionKey(b)
    ];
    expect(recorded).toMatchObject({ total: 3, holdingCount: 0, notHoldingCount: 3 });

    const round = readConditionRecord({ [CONDITION_READ_KEY]: record });
    const explained = explainCondition({
      condition: { outcome: b },
      scope: { ...round?.values },
      filters,
      clock: { now: NOW, label: "now" },
    });
    expect(explained.passed).toBe(false);
    expect(explained.clauses[0]?.actual).toBe("0 of 3 hold; match any");
  });
});
