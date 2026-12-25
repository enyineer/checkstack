import { describe, expect, it } from "bun:test";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { entityKind, testPluginMetadata } from "@checkstack/common";

import { createTriggerRegistry } from "../trigger-registry";
import { createChangeDeriverRegistry } from "../entity/change-derivers";
import { makeEntityDrivenTriggerSetup } from "@checkstack/automation-backend-api";
import { createOutcomeRegistry } from "./outcome-registry";
import { compileOutcomes, OutcomeTriggerPayloadSchema } from "./outcome-compiler";
import { collectOutcomeTriggerIssues } from "./outcome-trigger-validation";
import {
  HEALTH_OUTCOME_ID,
  healthChange,
  healthOutcome,
} from "../dispatch/outcome-test-fixtures";
import type { EventOutcomeSpec } from "@checkstack/automation-backend-api";
import { z } from "zod";
import { defineTrigger } from "@checkstack/automation-backend-api";

const noop = () => {};
const logger = { debug: noop, info: noop, warn: noop, error: noop } as never;

const incidentOpened: EventOutcomeSpec = {
  id: "incident_opened",
  shape: "event",
  domain: "incident",
  label: "Incident opened",
  entityKind: entityKind("incident"),
  targetDimensions: ["systems", "groups"],
  latestInstanceFor: async ({ systemId }) => systemId,
  matches: ({ changed }) => changed.prev === null,
  anchor: () => ({ systemIds: ["s1"] }),
};

function compiled() {
  const outcomes = createOutcomeRegistry();
  outcomes.register(healthOutcome(), testPluginMetadata({ pluginId: "healthcheck" }));
  outcomes.register(incidentOpened, testPluginMetadata({ pluginId: "incident" }));
  const triggers = createTriggerRegistry();
  const changeDerivers = createChangeDeriverRegistry();
  const result = compileOutcomes({
    outcomes: outcomes.getOutcomes(),
    triggerRegistry: triggers,
    changeDerivers,
    logger,
  });
  return { triggers, changeDerivers, result };
}

describe("compileOutcomes", () => {
  it("registers an entity-driven trigger with the outcome descriptor", () => {
    const { triggers, result } = compiled();
    expect(result.compiled).toEqual([HEALTH_OUTCOME_ID, "incident.incident_opened"]);
    const trigger = triggers.getTrigger(HEALTH_OUTCOME_ID);
    expect(trigger?.ownerPluginId).toBe("healthcheck");
    expect(trigger?.hook).toBeUndefined();
    expect(typeof trigger?.setup).toBe("function");
    expect(trigger?.configJsonSchema).toMatchObject({ type: "object" });
    expect(trigger?.outcome).toEqual({
      domain: "health",
      entityKind: entityKind("health"),
      shape: "state",
      targetDimensions: ["systems", "groups", "environments", "teams"],
      conditionLabel: "System is down",
      supportsAggregate: true,
      supportsHeldSince: expect.any(Boolean),
    });
    expect(triggers.getTrigger("incident.incident_opened")?.outcome).toMatchObject({
      shape: "event",
      supportsAggregate: false,
      supportsHeldSince: false,
      conditionLabel: undefined,
    });
  });

  it("declares the outcome payload shape (open for the domain payload)", () => {
    const payload = {
      systemId: "s1",
      entity: { kind: "health", id: "s1" },
      outcome: { id: HEALTH_OUTCOME_ID, params: {} },
      target: { matchedBy: ["groups" as const] },
      members: { holding: 1, total: 3 },
    };
    expect(OutcomeTriggerPayloadSchema.parse(payload)).toEqual(payload);
    const { triggers } = compiled();
    expect(triggers.getTrigger(HEALTH_OUTCOME_ID)?.contextKey?.({ payload })).toBe("s1");
  });

  it("routes state changes in both directions, and not a no-op", () => {
    const { changeDerivers } = compiled();
    const rising = healthChange({ systemId: "s1", prevStatus: "healthy", nextStatus: "unhealthy" });
    const falling = healthChange({ systemId: "s1", prevStatus: "unhealthy", nextStatus: "healthy" });
    const created = healthChange({ systemId: "s1", prevStatus: null, nextStatus: "healthy" });
    const deleted = healthChange({ systemId: "s1", prevStatus: "healthy", nextStatus: null });
    for (const change of [rising, falling, created, deleted]) {
      expect(changeDerivers.derive(change)).toEqual([HEALTH_OUTCOME_ID]);
    }
    expect(changeDerivers.derive({ ...rising, changedFields: [] })).toEqual([]);
  });

  it("routes every change of an event outcome's kind", () => {
    const { changeDerivers } = compiled();
    expect(
      changeDerivers.derive({
        ...healthChange({ systemId: "s1", prevStatus: "open", nextStatus: "open" }),
        kind: "incident",
        changedFields: [],
      }),
    ).toEqual(["incident.incident_opened"]);
  });

  it("compiles no trigger and no deriver for a condition-only outcome", () => {
    const outcomes = createOutcomeRegistry();
    outcomes.register(
      {
        ...healthOutcome(),
        id: "system_is_unhealthy_only",
        conditionOnly: true,
      },
      testPluginMetadata({ pluginId: "healthcheck" }),
    );
    const triggers = createTriggerRegistry();
    const changeDerivers = createChangeDeriverRegistry();
    const result = compileOutcomes({
      outcomes: outcomes.getOutcomes(),
      triggerRegistry: triggers,
      changeDerivers,
      logger,
    });
    expect(result).toEqual({ compiled: [], skipped: [] });
    expect(
      triggers.getTrigger("healthcheck.system_is_unhealthy_only"),
    ).toBeUndefined();
    expect(
      changeDerivers.derive(
        healthChange({ systemId: "s1", prevStatus: "healthy", nextStatus: "unhealthy" }),
      ),
    ).toEqual([]);
  });

  it("skips an outcome whose id collides with a registered trigger", () => {
    const outcomes = createOutcomeRegistry();
    outcomes.register(healthOutcome(), testPluginMetadata({ pluginId: "healthcheck" }));
    const triggers = createTriggerRegistry();
    triggers.register(
      defineTrigger({ category: "Test",
        id: "system_becomes_unhealthy",
        label: "Plain",
        description: "Plain",
        payloadSchema: z.object({}),
        setup: makeEntityDrivenTriggerSetup(),
      }),
      testPluginMetadata({ pluginId: "healthcheck" }),
    );
    const result = compileOutcomes({
      outcomes: outcomes.getOutcomes(),
      triggerRegistry: triggers,
      changeDerivers: createChangeDeriverRegistry(),
      logger,
    });
    expect(result.compiled).toEqual([]);
    expect(result.skipped[0]?.qualifiedId).toBe(HEALTH_OUTCOME_ID);
    expect(triggers.getTrigger(HEALTH_OUTCOME_ID)?.outcome).toBeUndefined();
  });
});

describe("collectOutcomeTriggerIssues", () => {
  const { triggers } = compiled();
  triggers.register(
    defineTrigger({ category: "Test",
      id: "plain",
      label: "Plain",
      description: "Plain",
      payloadSchema: z.object({}),
      setup: makeEntityDrivenTriggerSetup(),
    }),
    testPluginMetadata({ pluginId: "test" }),
  );
  const issuesFor = (trigger: Record<string, unknown>) =>
    collectOutcomeTriggerIssues({
      definition: AutomationDefinitionSchema.parse({
        name: "T",
        triggers: [trigger],
        actions: [],
      }),
      triggerRegistry: triggers,
    });

  it("accepts a valid outcome trigger", () => {
    expect(
      issuesFor({ event: HEALTH_OUTCOME_ID, target: { groups: ["g"] }, behavior: "all" }),
    ).toEqual([]);
  });

  it("requires a target on an outcome trigger", () => {
    expect(issuesFor({ event: HEALTH_OUTCOME_ID }).map((i) => i.path)).toEqual([
      ["triggers", 0, "target"],
    ]);
  });

  it("forbids target and behavior on a plain trigger", () => {
    expect(
      issuesFor({ event: "test.plain", target: { systems: ["s1"] }, behavior: "each" }).map(
        (i) => i.path,
      ),
    ).toEqual([
      ["triggers", 0, "target"],
      ["triggers", 0, "behavior"],
    ]);
  });

  it("allows first / all only for state outcomes", () => {
    expect(
      issuesFor({
        event: "incident.incident_opened",
        target: { systems: ["s1"] },
        behavior: "first",
      }).map((i) => i.path),
    ).toEqual([["triggers", 0, "behavior"]]);
  });

  it("rejects dimensions the outcome does not declare, include and exclude", () => {
    expect(
      issuesFor({
        event: "incident.incident_opened",
        target: { teams: ["t"], systems: ["s1"], exclude: { environments: ["e"] } },
      }).map((i) => i.path),
    ).toEqual([
      ["triggers", 0, "target", "teams"],
      ["triggers", 0, "target", "exclude", "environments"],
    ]);
  });

  it("skips unknown events (the trigger pass reports them)", () => {
    expect(issuesFor({ event: "nope.nope", target: { systems: ["s1"] } })).toEqual([]);
  });
});
