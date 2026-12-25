/**
 * Save-time checks for "this run's system": a trigger cannot target it, a
 * condition on it needs an outcome that accepts systems, ifNoSubject only
 * goes with it, and a condition that can never see a system is warned about
 * (no trigger provides a subject and no earlier set_subject step).
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  definePluginMetadata,
  testPluginMetadata,
  Versioned,
  defineHook,
} from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  entityRef,
  type ActionInput,
  type ConditionInput,
} from "@checkstack/automation-common";
import { createTriggerRegistry } from "../trigger-registry";
import { createChangeDeriverRegistry } from "../entity/change-derivers";
import { createOutcomeRegistry } from "./outcome-registry";
import { compileOutcomes } from "./outcome-compiler";
import type { StateOutcomeSpec } from "@checkstack/automation-backend-api";
import { lookupOf, sampleCatalog } from "./fake-target-providers";
import { collectOutcomeConditionIssues } from "./outcome-condition-validation";
import {
  collectOutcomeTriggerIssues,
  TRIGGER_SUBJECT_TARGET_MESSAGE,
} from "./outcome-trigger-validation";
import { collectSubjectWarnings, NO_SUBJECT_SOURCE_MESSAGE } from "./subject-checks";
import { defineTrigger } from "@checkstack/automation-backend-api";
import { entityKind } from "@checkstack/common";

const plugin = definePluginMetadata(testPluginMetadata({ pluginId: "maint" }));
const noop = () => {};
const logger = { debug: noop, info: noop, warn: noop, error: noop } as never;

const inMaintenance: StateOutcomeSpec<{ active: boolean }, { minMinutes: number }> = {
  id: "system_in_maintenance",
  shape: "state",
  domain: "maintenance",
  label: "Maintenance starts",
  conditionLabel: "System is in maintenance",
  entityKind: entityKind("maint"),
  targetDimensions: ["systems", "groups", "environments"],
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

function setup() {
  const outcomes = createOutcomeRegistry();
  outcomes.register(inMaintenance, plugin);
  outcomes.register(
    { ...inMaintenance, id: "group_only", conditionLabel: "Group is frozen", targetDimensions: ["groups"] },
    plugin,
  );
  const triggers = createTriggerRegistry();
  compileOutcomes({
    outcomes: outcomes.getOutcomes(),
    triggerRegistry: triggers,
    changeDerivers: createChangeDeriverRegistry(),
    logger,
  });
  triggers.register(
    defineTrigger({ category: "Test",
      id: "jira_issue",
      label: "Jira issue",
      payloadSchema: z.object({ issueKey: z.string() }),
      hook: defineHook({ plugin: { pluginId: "jira" }, id: "issue", payload: z.object({ issueKey: z.string() }) }),
    }),
    testPluginMetadata({ pluginId: "jira" }),
  );
  triggers.register(
    defineTrigger({ category: "Test",
      id: "system_changed",
      label: "System changed",
      payloadSchema: z.object({ systemId: entityRef("catalog.system") }),
      hook: defineHook({ plugin: { pluginId: "catalog" }, id: "system-changed", payload: z.object({ systemId: entityRef("catalog.system") }) }),
    }),
    testPluginMetadata({ pluginId: "catalog" }),
  );
  const catalog = sampleCatalog();
  return {
    triggers,
    outcomeDeps: { outcomes, targets: lookupOf(Object.values(catalog)) },
  };
}

const subjectCondition = (extra: Record<string, unknown> = {}): ConditionInput => ({
  not: {
    outcome: { id: "maint.system_in_maintenance", target: { subject: true }, ...extra },
  },
});

const definition = ({
  event,
  conditions = [],
  actions = [],
}: {
  event: string;
  conditions?: ConditionInput[];
  actions?: unknown[];
}) =>
  AutomationDefinitionSchema.parse({
    name: "T",
    triggers: [{ event, ...(event.startsWith("maint.") ? { target: { groups: ["g_pay"] } } : {}) }],
    conditions,
    actions,
  });

describe("trigger targets", () => {
  it("reject this run's system with a fix", () => {
    const { triggers } = setup();
    const issues = collectOutcomeTriggerIssues({
      definition: AutomationDefinitionSchema.parse({
        name: "T",
        triggers: [{ event: "maint.system_in_maintenance", target: { subject: true } }],
        conditions: [],
        actions: [],
      }),
      triggerRegistry: triggers,
    });
    expect(issues).toEqual([
      { path: ["triggers", 0, "target", "subject"], message: TRIGGER_SUBJECT_TARGET_MESSAGE },
    ]);
    expect(TRIGGER_SUBJECT_TARGET_MESSAGE).toContain("Use subject: true in conditions instead");
  });
});

describe("conditions on this run's system", () => {
  it("are valid on an outcome that accepts systems, with or without ifNoSubject", async () => {
    const { outcomeDeps } = setup();
    for (const extra of [{}, { ifNoSubject: "pass" }, { ifNoSubject: "stop" }]) {
      expect(
        await collectOutcomeConditionIssues({
          definition: definition({ event: "maint.system_in_maintenance", conditions: [subjectCondition(extra)] }),
          outcomes: outcomeDeps,
        }),
      ).toEqual([]);
    }
  });

  it("reject an outcome that cannot be targeted by systems", async () => {
    const { outcomeDeps } = setup();
    const issues = await collectOutcomeConditionIssues({
      definition: definition({
        event: "maint.system_in_maintenance",
        conditions: [{ outcome: { id: "maint.group_only", target: { subject: true } } }],
      }),
      outcomes: outcomeDeps,
    });
    expect(issues).toEqual([
      {
        path: ["conditions", 0, "outcome", "target", "subject"],
        message: expect.stringContaining("This run's system cannot be used here"),
      },
    ]);
  });

  it("reject ifNoSubject on a fixed target", async () => {
    const { outcomeDeps } = setup();
    const issues = await collectOutcomeConditionIssues({
      definition: definition({
        event: "maint.system_in_maintenance",
        conditions: [
          { outcome: { id: "maint.system_in_maintenance", target: { systems: ["s1"] }, ifNoSubject: "pass" } },
        ],
      }),
      outcomes: outcomeDeps,
    });
    expect(issues).toEqual([
      {
        path: ["conditions", 0, "outcome", "ifNoSubject"],
        message: expect.stringContaining("only applies to a condition on this run's system"),
      },
    ]);
  });

  it("schema: a subject target cannot also list systems, groups or teams", () => {
    const parsed = AutomationDefinitionSchema.safeParse({
      name: "T",
      triggers: [{ event: "x.y" }],
      conditions: [{ outcome: { id: "a.b", target: { subject: true, groups: ["g"] } } }],
      actions: [],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("collectSubjectWarnings", () => {
  const warnings = (args: { event: string; conditions?: ConditionInput[]; actions?: unknown[] }) =>
    collectSubjectWarnings({ definition: definition(args), triggerRegistry: setup().triggers });

  it("is silent when a trigger provides a subject (outcome or system payload)", () => {
    expect(warnings({ event: "maint.system_in_maintenance", conditions: [subjectCondition()] })).toEqual([]);
    expect(warnings({ event: "catalog.system_changed", conditions: [subjectCondition()] })).toEqual([]);
  });

  it("warns when no trigger provides one and no set_subject runs first", () => {
    expect(warnings({ event: "jira.jira_issue", conditions: [subjectCondition()] })).toEqual([
      { path: ["conditions", 0, "not", "outcome", "target", "subject"], message: NO_SUBJECT_SOURCE_MESSAGE },
    ]);
    // A guard step before the set_subject is warned about; one after is not.
    const guard: ActionInput = { condition: subjectCondition() };
    const set: ActionInput = { set_subject: { systems: ["s1"] } };
    expect(
      warnings({ event: "jira.jira_issue", actions: [guard, set, guard] }).map((w) => w.path),
    ).toEqual([["actions", 0, "condition", "not", "outcome", "target", "subject"]]);
  });

  it("ignores fixed targets", () => {
    expect(
      warnings({
        event: "jira.jira_issue",
        conditions: [{ outcome: { id: "maint.system_in_maintenance", target: { systems: ["s1"] } } }],
      }),
    ).toEqual([]);
  });
});
