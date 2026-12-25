/**
 * The run subject end to end through the engine: a trigger about a system
 * seeds it, a trigger about no system starts empty, and a `set_subject`
 * step adopts the systems of an incident artifact, stores them on the run
 * and records before -> after in the step trace.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  AutomationDefinitionSchema,
  entityRef,
  entityRefArray,
} from "@checkstack/automation-common";
import { createActionRegistry } from "../action-registry";
import { createArtifactTypeRegistry } from "../artifact-type-registry";
import { defineArtifactType, type ActionDefinition } from "@checkstack/automation-backend-api";
import { createTriggerRegistry } from "../trigger-registry";
import {
  definePluginMetadata,
  testPluginMetadata,
  Versioned,
  defineHook,
} from "@checkstack/common";
import { lookupOf, sampleCatalog } from "../outcomes/fake-target-providers";
import { createOutcomeRegistry } from "../outcomes/outcome-registry";
import type { DispatchDeps } from "./types";
import { dispatchTrigger } from "./engine";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import type { LoadedAutomation } from "./types";
import { defineAction } from "@checkstack/automation-backend-api";
import { defineTrigger } from "@checkstack/automation-backend-api";
import { entityKind } from "@checkstack/common";

const incidentArtifact = defineArtifactType({
  id: "incident",
  label: "Incident",
  schema: z.object({ id: z.string(), systemIds: entityRefArray("catalog.system") }),
});

const openIncident = defineAction({ category: "Test",
  id: "open_incident",
  label: "Open incident",
  config: new Versioned({
    version: 1,
    schema: z.object({ systems: z.string().max(1000).describe("Comma separated") }),
  }),
  produces: incidentArtifact,
  execute: async (ctx) => ({
    ok: true,
    artifact: { id: "inc-1", systemIds: ctx.config.systems.split(",") },
  }),
});

/** Maintenance rows by system id; s1 is in maintenance. */
const MAINTENANCE = new Map<string, Record<string, unknown>>([
  ["s1", { active: true }],
  ["s2", { active: false }],
]);

function withMaintenanceOutcome(deps: DispatchDeps): void {
  const outcomes = createOutcomeRegistry();
  outcomes.register(
    {
      id: "maintenance_starts",
      shape: "state",
      domain: "maintenance",
      label: "Maintenance starts",
      conditionLabel: "System is in maintenance",
      entityKind: entityKind("maint"),
      targetDimensions: ["systems", "groups", "environments"],
      latestInstanceFor: async ({ systemId }) => systemId,
      params: new Versioned({ version: 1, schema: z.object({}) }),
      holds: ({ state }) => state.active === true,
      anchor: ({ entityId }) => ({ systemIds: [entityId] }),
      instancesFor: async ({ systemIds }) => [...systemIds],
    },
    definePluginMetadata(testPluginMetadata({ pluginId: "maintenance" })),
  );
  deps.outcomeConditions = { outcomes, targets: lookupOf(Object.values(sampleCatalog())) };
  deps.entityResolverFor = (kind) =>
    kind === "maint"
      ? async (ids) =>
          Object.fromEntries(
            ids.flatMap((id) => (MAINTENANCE.has(id) ? [[id, MAINTENANCE.get(id)!]] : [])),
          )
      : undefined;
}

function setup() {
  const triggers = createTriggerRegistry();
  triggers.register(
    defineTrigger({ category: "Test",
      id: "jira_issue",
      label: "Jira issue",
      payloadSchema: z.object({ issueKey: z.string() }),
      hook: defineHook({ plugin: { pluginId: "test" }, id: "jira-issue", payload: z.object({ issueKey: z.string() }) }),
    }),
    testPlugin,
  );
  triggers.register(
    defineTrigger({ category: "Test",
      id: "system_changed",
      label: "System changed",
      payloadSchema: z.object({ systemId: entityRef("catalog.system") }),
      hook: defineHook({ plugin: { pluginId: "test" }, id: "system-changed", payload: z.object({ systemId: entityRef("catalog.system") }) }),
    }),
    testPlugin,
  );
  const actions = createActionRegistry();
  const rec = makeRecordingAction();
  actions.register(rec.definition, testPlugin);
  actions.register(openIncident, testPlugin);
  const artifactTypes = createArtifactTypeRegistry();
  artifactTypes.register(incidentArtifact, testPlugin);
  const made = makeDispatchDeps({ actions, artifactTypes, triggers });
  return { ...made, rec };
}

function automation(event: string, actions: unknown[]): LoadedAutomation {
  const definition = AutomationDefinitionSchema.parse({
    name: "Test",
    triggers: [{ event }],
    conditions: [],
    actions,
    mode: "parallel",
    max_runs: 10,
  });
  return { id: "auto-1", name: "Test", status: "enabled", definition, runAs: "app-test" };
}

describe("run subject through the engine", () => {
  it("a trigger about a system seeds subject.system and stores it on the run", async () => {
    const { deps, runs, rec } = setup();
    const result = await dispatchTrigger(deps, {
      automation: automation("test.system_changed", [
        { action: "test.record", config: { value: "{{ subject.system }}" } },
      ]),
      triggerId: "system_changed",
      triggerEventId: "test.system_changed",
      payload: { systemId: "sys-a" },
      contextKey: "sys-a",
    });
    expect(result.status).toBe("success");
    expect(rec.calls[0]?.value).toBe("sys-a");
    expect([...runs.runs.values()][0]?.subject).toEqual({ systems: ["sys-a"] });
  });

  it("set_subject adopts the systems of an incident artifact and traces the change", async () => {
    const { deps, runs, rec } = setup();
    const result = await dispatchTrigger(deps, {
      automation: automation("test.jira_issue", [
        { id: "mirror", action: "test.open_incident", config: { systems: "s2,s1" } },
        { id: "adopt", set_subject: { from: "{{ artifacts.mirror.incident }}" } },
        { action: "test.record", config: { value: "{{ subject.systems | join(',') }}" } },
      ]),
      triggerId: "jira_issue",
      triggerEventId: "test.jira_issue",
      payload: { issueKey: "OPS-1" },
      contextKey: "OPS-1",
    });
    expect(result.status).toBe("success");
    expect(rec.calls[0]?.value).toBe("s2,s1");
    const run = [...runs.runs.values()][0]!;
    expect(run.subject).toEqual({ systems: ["s2", "s1"] });
    const step = runs.steps.find((s) => s.actionKind === "set_subject");
    expect(step?.status).toBe("success");
    expect(step?.resultPayload).toEqual({
      subject: {
        before: { systems: [] },
        after: { systems: ["s2", "s1"] },
        source: "the systems of artifacts.mirror.incident",
        mode: "replace",
      },
    });
  });

  it("a set_subject that names no artifact fails the step with the reason", async () => {
    const { deps, runs } = setup();
    const result = await dispatchTrigger(deps, {
      automation: automation("test.jira_issue", [
        { set_subject: { from: "{{ trigger.payload.issueKey }}" } },
      ]),
      triggerId: "jira_issue",
      triggerEventId: "test.jira_issue",
      payload: { issueKey: "OPS-1" },
      contextKey: "OPS-1",
    });
    expect(result.status).toBe("failed");
    expect(runs.steps[0]?.errorMessage).toContain("must name an artifact");
  });

  const notInMaintenance = (ifNoSubject?: string) => ({
    condition: {
      not: {
        outcome: {
          id: "maintenance.maintenance_starts",
          target: { subject: true },
          ...(ifNoSubject ? { ifNoSubject } : {}),
        },
      },
    },
  });

  const runJira = async (actions: unknown[]) => {
    const made = setup();
    withMaintenanceOutcome(made.deps);
    const result = await dispatchTrigger(made.deps, {
      automation: automation("test.jira_issue", actions),
      triggerId: "jira_issue",
      triggerEventId: "test.jira_issue",
      payload: { issueKey: "OPS-1" },
      contextKey: "OPS-1",
    });
    return { ...made, result };
  };
  const record = { action: "test.record", config: { value: "ran" } };

  it("a guard on this run's system after set_subject suppresses only its own system", async () => {
    const own = await runJira([{ set_subject: { systems: ["s1"] } }, notInMaintenance(), record]);
    expect(own.rec.calls).toHaveLength(0);
    // Stopped by the guard, not failed for a missing snapshot.
    expect(own.result.status).toBe("success");
    // The guard evaluated to false (the gate), not an evaluation error.
    expect(own.runs.steps.find((step) => step.actionKind === "condition")?.errorMessage).toBe(
      "condition gate failed",
    );
    const neighbor = await runJira([{ set_subject: { systems: ["s2"] } }, notInMaintenance(), record]);
    expect(neighbor.result.status).toBe("success");
    expect(neighbor.rec.calls).toHaveLength(1);
  });

  it("with no system: fail makes not pass, stop stops the run without an error", async () => {
    const fail = await runJira([notInMaintenance(), record]);
    expect(fail.rec.calls).toHaveLength(1);
    const stop = await runJira([notInMaintenance("stop"), record]);
    expect(stop.rec.calls).toHaveLength(0);
    expect(stop.result.status).not.toBe("failed");
    expect(stop.runs.steps[0]?.resultPayload).toMatchObject({ stopped: expect.any(String) });
  });
});
