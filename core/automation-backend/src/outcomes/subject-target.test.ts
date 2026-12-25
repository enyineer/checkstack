/**
 * Outcome conditions on "this run's system" (`target: { subject: true }`):
 * the target resolves per run to the run's subject systems, match any / all
 * applies over that set, the snapshot key depends on the subject, and an
 * empty subject takes the condition's `ifNoSubject` branch (never a silent
 * false).
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  definePluginMetadata,
  testPluginMetadata,
  Versioned,
  type Logger,
} from "@checkstack/common";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import {
  runSubjectScope,
  type Condition,
  type OutcomeCondition,
  type RunSubject,
} from "@checkstack/automation-common";
import { evaluateCondition } from "../dispatch/condition";
import { enrichScopeWithOutcomes, type EntityKindResolver } from "../dispatch/state-scope";
import { explainCondition } from "../explain/explain-condition";
import { createOutcomeRegistry } from "./outcome-registry";
import type { StateOutcomeSpec } from "@checkstack/automation-backend-api";
import { fakeReader, lookupOf, sampleCatalog } from "./fake-target-providers";
import {
  outcomeConditionKey,
  targetForRun,
  type OutcomeConditionBody,
  type OutcomeConditionSnapshot,
} from "./outcome-conditions";
import { NoSubjectStopError, inspectOutcomeCondition } from "./outcome-condition-inspect";
import { entityKind } from "@checkstack/common";

const filters = createDefaultFilterRegistry();
const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;
const NOW = new Date("2026-01-06T12:00:00Z");

type MaintState = { active: boolean };

const spec: StateOutcomeSpec<MaintState, { minMinutes: number }> = {
  id: "system_in_maintenance",
  shape: "state",
  domain: "maintenance",
  label: "Maintenance starts",
  conditionLabel: "System is in maintenance",
  entityKind: entityKind("maint"),
  targetDimensions: ["systems", "groups", "environments", "teams"],
  latestInstanceFor: async ({ systemId }) => systemId,
  params: new Versioned({
    version: 1,
    schema: z.object({
      minMinutes: z.number().int().min(0).max(1440).default(0).describe("Minimum minutes."),
    }),
  }),
  holds: ({ state }) => state.active === true,
  anchor: ({ entityId }) => ({ systemIds: [entityId] }),
  instancesFor: async ({ systemIds }) => [...systemIds],
};

function setup(states: Record<string, MaintState>) {
  const registry = createOutcomeRegistry();
  registry.register(spec, definePluginMetadata(testPluginMetadata({ pluginId: "maint" })));
  const targets = lookupOf(Object.values(sampleCatalog()));
  const rows = new Map(Object.entries(states));
  const resolver: EntityKindResolver = async (ids) => {
    const out: Record<string, Record<string, unknown>> = {};
    for (const id of ids) {
      const row = rows.get(id);
      if (row) out[id] = row;
    }
    return out;
  };
  const enrich = async ({
    conditions,
    subject,
  }: {
    conditions: OutcomeConditionBody[];
    subject: RunSubject;
  }) =>
    enrichScopeWithOutcomes({
      scope: { subject: runSubjectScope(subject) },
      logger,
      conditions,
      outcomeDeps: { outcomes: registry, targets },
      reader: async () => fakeReader,
      entityResolverFor: (kind) => (kind === "maint" ? resolver : undefined),
      now: NOW,
    });
  return { enrich };
}

const body = (overrides: Partial<OutcomeConditionBody> = {}): OutcomeConditionBody => ({
  id: "maint.system_in_maintenance",
  target: { subject: true },
  match: "any",
  ...overrides,
});
const cond = (overrides: Partial<OutcomeConditionBody> = {}): OutcomeCondition => ({
  outcome: body(overrides),
});
const evaluate = (condition: Condition, scope: Record<string, unknown>) =>
  evaluateCondition(condition, scope, filters, { now: NOW });

describe("subject target: resolution", () => {
  it("materializes to the run's systems, keeping environments and exclude", () => {
    expect(
      targetForRun({
        target: { subject: true, environments: ["e_prod"], exclude: { systems: ["s3"] } },
        subject: { systems: ["s1", "s3"] },
      }),
    ).toEqual({ systems: ["s1", "s3"], environments: ["e_prod"], exclude: { systems: ["s3"] } });
    expect(targetForRun({ target: { subject: true }, subject: { systems: [] } })).toBeUndefined();
    // A fixed target is unchanged.
    expect(targetForRun({ target: { groups: ["g_pay"] }, subject: { systems: ["s1"] } })).toEqual({
      groups: ["g_pay"],
    });
  });

  it("keys the snapshot on the resolved subject, so two runs never share one", () => {
    const b = body();
    const a = outcomeConditionKey(b, { subject: { systems: ["s1"] } });
    expect(outcomeConditionKey(b, { subject: { systems: ["s2"] } })).not.toBe(a);
    // Order and duplicates do not matter.
    expect(outcomeConditionKey(b, { subject: { systems: ["s2", "s1", "s1"] } })).toBe(
      outcomeConditionKey(b, { subject: { systems: ["s1", "s2"] } }),
    );
    // A fixed target ignores the subject.
    const fixed = body({ target: { systems: ["s1"] } });
    expect(outcomeConditionKey(fixed, { subject: { systems: ["s9"] } })).toBe(
      outcomeConditionKey(fixed),
    );
  });

  it("the run's own system in maintenance holds; a neighbor in maintenance does not", async () => {
    const { enrich } = setup({ s1: { active: true }, s2: { active: false } });
    const own = await enrich({ conditions: [body()], subject: { systems: ["s1"] } });
    expect(evaluate(cond(), own)).toBe(true);
    const neighbor = await enrich({ conditions: [body()], subject: { systems: ["s2"] } });
    expect(evaluate(cond(), neighbor)).toBe(false);
  });
});

describe("subject target: several systems", () => {
  const states = { s1: { active: true }, s2: { active: false }, s3: { active: true } };

  it("any holds when one of the run's systems holds", async () => {
    const { enrich } = setup(states);
    const scope = await enrich({ conditions: [body()], subject: { systems: ["s1", "s2"] } });
    expect(evaluate(cond(), scope)).toBe(true);
  });

  it("all holds only when every one of the run's systems holds", async () => {
    const { enrich } = setup(states);
    const mixed = await enrich({
      conditions: [body({ match: "all" })],
      subject: { systems: ["s1", "s2"] },
    });
    expect(evaluate(cond({ match: "all" }), mixed)).toBe(false);
    const both = await enrich({
      conditions: [body({ match: "all" })],
      subject: { systems: ["s1", "s3"] },
    });
    expect(evaluate(cond({ match: "all" }), both)).toBe(true);
  });

  it("environments still scope the subject", async () => {
    const { enrich } = setup(states);
    // s3 is in production, s1 too; s2 is staging.
    const b = body({ target: { subject: true, environments: ["e_stage"] } });
    const scope = await enrich({ conditions: [b], subject: { systems: ["s1", "s2"] } });
    // Only s2 is in staging and it does not hold.
    expect(evaluate({ outcome: b }, scope)).toBe(false);
  });
});

describe("subject target: a run with no system", () => {
  const empty: RunSubject = { systems: [] };

  it("fail (the default) makes the condition false, and not makes it pass", async () => {
    const { enrich } = setup({ s1: { active: true } });
    const scope = await enrich({ conditions: [body()], subject: empty });
    const key = outcomeConditionKey(body(), { subject: empty });
    expect((scope.outcomes as Record<string, OutcomeConditionSnapshot>)[key]).toMatchObject({
      noSubject: true,
    });
    expect(evaluate(cond(), scope)).toBe(false);
    expect(evaluate(cond({ ifNoSubject: "fail" }), scope)).toBe(false);
    expect(evaluate({ not: cond() }, scope)).toBe(true);
  });

  it("pass makes the condition true", async () => {
    const { enrich } = setup({});
    const b = body({ ifNoSubject: "pass" });
    const scope = await enrich({ conditions: [b], subject: empty });
    expect(evaluate({ outcome: b }, scope)).toBe(true);
  });

  it("stop throws NoSubjectStopError so the engine stops the run", async () => {
    const { enrich } = setup({});
    const b = body({ ifNoSubject: "stop" });
    const scope = await enrich({ conditions: [b], subject: empty });
    expect(() => evaluate({ outcome: b }, scope)).toThrow(NoSubjectStopError);
    expect(inspectOutcomeCondition({ outcome: b }, scope, NOW).noSubject).toEqual({
      ifNoSubject: "stop",
    });
  });

  it("explain says the run has no system", async () => {
    const { enrich } = setup({});
    const scope = await enrich({ conditions: [body()], subject: empty });
    const explained = explainCondition({
      condition: cond(),
      scope,
      filters,
      clock: { now: NOW },
    });
    expect(explained.clauses[0]?.actual).toBe("this run is not about a system");
    expect(explained.passed).toBe(false);
  });
});
