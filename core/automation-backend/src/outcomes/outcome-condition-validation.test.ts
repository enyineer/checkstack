import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  definePluginMetadata,
  testPluginMetadata,
  Versioned,
} from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  type ConditionInput,
} from "@checkstack/automation-common";
import { createActionRegistry } from "../action-registry";
import { createTriggerRegistry } from "../trigger-registry";
import { collectDefinitionIssues } from "../validate-definition";
import { createOutcomeRegistry } from "./outcome-registry";
import type { EventOutcomeSpec, StateOutcomeSpec } from "@checkstack/automation-backend-api";
import { lookupOf, sampleCatalog } from "./fake-target-providers";
import {
  collectOutcomeConditionIssues,
  OUTCOME_CONDITIONS_UNAVAILABLE_MESSAGE,
} from "./outcome-condition-validation";
import { entityKind } from "@checkstack/common";

const plugin = definePluginMetadata(testPluginMetadata({ pluginId: "maint" }));

const stateOutcome: StateOutcomeSpec<{ active: boolean }, { minMinutes: number }> = {
  id: "system_in_maintenance",
  shape: "state",
  domain: "maintenance",
  label: "Maintenance starts",
  conditionLabel: "System is in maintenance",
  entityKind: entityKind("maint"),
  targetDimensions: ["systems", "groups"],
  latestInstanceFor: async ({ systemId }) => systemId,
  params: new Versioned({
    version: 1,
    schema: z.object({
      minMinutes: z.number().int().min(0).max(1440).default(0).describe("Minimum minutes."),
    }),
  }),
  holds: ({ state }) => state.active,
  anchor: ({ entityId }) => ({ systemIds: [entityId] }),
  instancesFor: async ({ systemIds }) => [...systemIds],
};

const eventOutcome: EventOutcomeSpec = {
  id: "maintenance_announced",
  shape: "event",
  domain: "maintenance",
  label: "Maintenance announced",
  entityKind: entityKind("maint"),
  targetDimensions: ["systems"],
  latestInstanceFor: async ({ systemId }) => systemId,
  matches: () => true,
  anchor: ({ entityId }) => ({ systemIds: [entityId] }),
};

function deps() {
  const outcomes = createOutcomeRegistry();
  outcomes.register(stateOutcome, plugin);
  outcomes.register(
    { ...stateOutcome, id: "no_since", conditionLabel: "No since" },
    plugin,
  );
  outcomes.register(
    {
      ...stateOutcome,
      id: "with_since",
      conditionLabel: "With since",
      heldSince: async () => new Date(),
    },
    plugin,
  );
  outcomes.register(eventOutcome, plugin);
  const catalog = sampleCatalog();
  return { outcomes, targets: lookupOf([catalog.systems, catalog.groups]) };
}

const definitionWith = (conditions: ConditionInput[]) =>
  AutomationDefinitionSchema.parse({
    name: "T",
    triggers: [{ event: "a.b" }],
    conditions,
    actions: [],
  });

const check = (condition: ConditionInput) =>
  collectOutcomeConditionIssues({
    definition: definitionWith([condition]),
    outcomes: deps(),
  });

describe("collectOutcomeConditionIssues", () => {
  it("accepts a valid outcome condition", async () => {
    expect(
      await check({
        outcome: {
          id: "maint.with_since",
          target: { groups: ["g_pay"], exclude: { systems: ["s1"] } },
          config: { minMinutes: 5 },
          match: "all",
          for: { minutes: 5 },
        },
      }),
    ).toEqual([]);
  });

  it("rejects an unknown outcome and a trigger-only outcome", async () => {
    const unknown = await check({ outcome: { id: "x.y", target: { systems: ["s1"] } } });
    expect(unknown).toEqual([
      { path: ["conditions", 0, "outcome", "id"], message: expect.stringContaining("Unknown outcome") },
    ]);
    const event = await check({
      not: { outcome: { id: "maint.maintenance_announced", target: { systems: ["s1"] } } },
    });
    expect(event).toEqual([
      {
        path: ["conditions", 0, "not", "outcome", "id"],
        message: expect.stringContaining("can only be used as a trigger"),
      },
    ]);
  });

  it("rejects target dimensions the outcome or the instance does not support", async () => {
    const issues = await check({
      outcome: {
        id: "maint.system_in_maintenance",
        target: { teams: ["t_sre"], exclude: { environments: ["e_prod"] } },
      },
    });
    expect(issues.map((i) => i.path)).toEqual([
      ["conditions", 0, "outcome", "target", "teams"],
      ["conditions", 0, "outcome", "target", "exclude", "environments"],
    ]);
    expect(issues[0]?.message).toContain("cannot be targeted by teams");
  });

  it("allows for only when the outcome knows since when it holds", async () => {
    const issues = await check({
      outcome: {
        id: "maint.no_since",
        target: { systems: ["s1"] },
        for: { minutes: 5 },
      },
    });
    expect(issues).toEqual([
      {
        path: ["conditions", 0, "outcome", "for"],
        message: expect.stringContaining('Remove "for"'),
      },
    ]);
    const template = await check({
      outcome: {
        id: "maint.with_since",
        target: { systems: ["s1"] },
        for: { template: "{{ 60 }}" },
      },
    });
    expect(template[0]?.message).toContain("not a template");
  });

  it("validates config against the params schema", async () => {
    const issues = await check({
      outcome: {
        id: "maint.system_in_maintenance",
        target: { systems: ["s1"] },
        config: { minMinutes: -1, typo: true },
      },
    });
    expect(issues.map((i) => i.path)).toEqual(
      expect.arrayContaining([["conditions", 0, "outcome", "config", "minMinutes"]]),
    );
    expect(issues.length).toBeGreaterThanOrEqual(2);
  });

  it("reports every outcome condition when no registries are wired", async () => {
    const issues = await collectOutcomeConditionIssues({
      definition: definitionWith([
        { outcome: { id: "maint.system_in_maintenance", target: { systems: ["s1"] } } },
      ]),
      outcomes: undefined,
    });
    expect(issues).toEqual([
      { path: ["conditions", 0, "outcome"], message: OUTCOME_CONDITIONS_UNAVAILABLE_MESSAGE },
    ]);
  });

  it("runs as part of collectDefinitionIssues", async () => {
    const issues = await collectDefinitionIssues(
      {
        name: "T",
        triggers: [{ event: "unknown.trigger" }],
        conditions: [{ outcome: { id: "x.y", target: { systems: ["s1"] } } }],
        actions: [],
      },
      {
        triggerRegistry: createTriggerRegistry(),
        actionRegistry: createActionRegistry(),
        outcomes: deps(),
      },
    );
    expect(issues).toContainEqual({
      path: ["conditions", 0, "outcome", "id"],
      message: expect.stringContaining("Unknown outcome"),
    });
  });
});
