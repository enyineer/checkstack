/**
 * The run subject: which triggers provide one (derived from the payload
 * schema's entity refs, no hand list), what a run starts with, and the
 * `set_subject` step that adopts the systems of an artifact (an incident a
 * Jira-triggered run mirrors) or a list.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import {
  entityRef,
  entityRefArray,
  runSubjectScope,
  type AutomationDefinition,
} from "@checkstack/automation-common";
import { createTriggerRegistry } from "../trigger-registry";
import { createArtifactTypeRegistry } from "../artifact-type-registry";
import { defineArtifactType, defineTrigger } from "@checkstack/automation-backend-api";
import { defineEntityType } from "@checkstack/automation-backend-api";
import { createChangeDeriverRegistry } from "../entity/change-derivers";
import { defineEntityTrigger, toTriggerDefinition } from "@checkstack/automation-backend-api";
import { createOutcomeRegistry } from "../outcomes/outcome-registry";
import { compileOutcomes } from "../outcomes/outcome-compiler";
import type { EventOutcomeSpec } from "@checkstack/automation-backend-api";
import { HEALTH_OUTCOME_ID, healthOutcome } from "./outcome-test-fixtures";
import { resolveRunSubject, resolveSetSubject, subjectOfArtifact } from "./run-subject";
import { entityKind, testPluginMetadata, defineHook } from "@checkstack/common";

const plugin = testPluginMetadata({ pluginId: "test" });
const noop = () => {};
const logger = { debug: noop, info: noop, warn: noop, error: noop } as never;

function hookTrigger(id: string, payloadSchema: z.ZodType) {
  return defineTrigger({ category: "Test",
    id,
    label: id,
    payloadSchema,
    hook: defineHook({ plugin: { pluginId: "test" }, id: id.replaceAll("_", "-"), payload: payloadSchema }),
  });
}

/** A minimal entity both entity-driven test triggers watch. */
const testEntity = defineEntityType({
  kind: entityKind("test"),
  state: z.object({ systemId: z.string(), incidentId: z.string() }),
});

describe("providesSubject is derived for every kind of trigger", () => {
  it("hook triggers: from the payload's system refs (one, many, none)", () => {
    const registry = createTriggerRegistry();
    registry.register(
      hookTrigger("system_changed", z.object({ systemId: entityRef("catalog.system") })),
      plugin,
    );
    registry.register(
      hookTrigger(
        "incident_opened",
        z.object({ systemIds: entityRefArray("catalog.system") }),
      ),
      plugin,
    );
    registry.register(
      hookTrigger(
        "two_systems",
        z.object({
          sourceSystemId: entityRef("catalog.system"),
          targetSystemId: entityRef("catalog.system"),
        }),
      ),
      plugin,
    );
    registry.register(
      hookTrigger("jira_issue", z.object({ issueKey: z.string(), systemId: z.string() })),
      plugin,
    );
    // An environment ref alone is not a subject.
    registry.register(
      hookTrigger("env_only", z.object({ environmentId: entityRef("catalog.environment") })),
      plugin,
    );
    const provision = (id: string) => registry.getTrigger(`test.${id}`)?.subjectProvision;
    expect(provision("system_changed")).toBe("one");
    expect(provision("incident_opened")).toBe("many");
    expect(provision("two_systems")).toBe("many");
    // A plain string named systemId is NOT a system ref: no hand list.
    expect(provision("jira_issue")).toBe("none");
    expect(provision("env_only")).toBe("none");
  });

  it("entity-driven triggers: from their payload schema too", () => {
    const registry = createTriggerRegistry();
    const aboutSystem = defineEntityTrigger({ category: "Test",
      entity: testEntity,
      toPayload: (changed) => ({ systemId: changed.next?.systemId ?? changed.id }),
      id: "health_changed",
      label: "Health changed",
      description: "Health changed",
      payloadSchema: z.object({ systemId: entityRef("catalog.system") }),
      when: () => true,
    });
    const aboutIncident = defineEntityTrigger({ category: "Test",
      entity: testEntity,
      toPayload: (changed) => ({ incidentId: changed.next?.incidentId ?? changed.id }),
      id: "incident_updated",
      label: "Incident updated",
      description: "Incident updated",
      payloadSchema: z.object({ incidentId: z.string() }),
      when: () => true,
    });
    registry.register(toTriggerDefinition(aboutSystem), plugin);
    registry.register(toTriggerDefinition(aboutIncident), plugin);
    expect(registry.getTrigger("test.health_changed")?.subjectProvision).toBe("one");
    expect(registry.getTrigger("test.incident_updated")?.subjectProvision).toBe("none");
  });

  it("outcome triggers: always (the anchor), one unless the outcome says many", () => {
    const outcomes = createOutcomeRegistry();
    outcomes.register(healthOutcome(), testPluginMetadata({ pluginId: "healthcheck" }));
    const maintenanceStarts: EventOutcomeSpec = {
      id: "maintenance_starts",
      shape: "event",
      domain: "maintenance",
      label: "Maintenance starts",
      entityKind: entityKind("maintenance"),
      targetDimensions: ["systems"],
      latestInstanceFor: async ({ systemId }) => systemId,
      subjectCardinality: "many",
      matches: () => true,
      anchor: () => ({ systemIds: ["s1", "s2"] }),
    };
    outcomes.register(maintenanceStarts, testPluginMetadata({ pluginId: "maintenance" }));
    const triggers = createTriggerRegistry();
    compileOutcomes({
      outcomes: outcomes.getOutcomes(),
      triggerRegistry: triggers,
      changeDerivers: createChangeDeriverRegistry(),
      logger,
    });
    expect(triggers.getTrigger(HEALTH_OUTCOME_ID)?.subjectProvision).toBe("one");
    expect(triggers.getTrigger("maintenance.maintenance_starts")?.subjectProvision).toBe("many");
  });
});

describe("resolveRunSubject", () => {
  it("reads the system refs (and an environment) of the payload", () => {
    const registry = createTriggerRegistry();
    registry.register(
      hookTrigger(
        "changed",
        z.object({
          systemId: entityRef("catalog.system"),
          environmentId: entityRef("catalog.environment").optional(),
          note: z.string(),
        }),
      ),
      plugin,
    );
    const trigger = registry.getTrigger("test.changed");
    expect(
      resolveRunSubject({ trigger, payload: { systemId: "s1", environmentId: "e1", note: "x" } }),
    ).toEqual({ systems: ["s1"], environment: "e1" });
    expect(resolveRunSubject({ trigger: undefined, payload: { systemId: "s1" } })).toEqual({
      systems: [],
    });
  });
});

describe("set_subject", () => {
  const filters = createDefaultFilterRegistry();
  const artifactTypes = createArtifactTypeRegistry();
  // Mirrors the incident plugin's artifact: its systems are system refs.
  artifactTypes.register(
    defineArtifactType({
      id: "incident",
      label: "Incident",
      schema: z.object({
        id: z.string(),
        title: z.string(),
        systemIds: entityRefArray("catalog.system"),
      }),
    }),
    testPluginMetadata({ pluginId: "incident" }),
  );
  const definition: Pick<AutomationDefinition, "actions"> = {
    actions: [
      { id: "mirror", action: "incident.create", config: {}, enabled: true, continue_on_error: false },
      { set_subject: { from: "{{ artifacts.mirror.incident }}", mode: "replace" } },
    ],
  };
  const lookups = {
    getProduces: (id: string) => (id === "incident.create" ? "incident.incident" : undefined),
    getArtifactType: (id: string) => artifactTypes.getArtifactType(id),
  };
  const scope = {
    trigger: { payload: { issueKey: "OPS-1", systemIds: ["s7"] } },
    subject: runSubjectScope({ systems: [] }),
    artifacts: {
      mirror: { incident: { id: "i1", title: "Down", systemIds: ["s2", "s1", "s2"] } },
    },
  };

  it("adopts the systems of an incident artifact through its schema", () => {
    const resolved = resolveSetSubject({
      config: { from: "{{ artifacts.mirror.incident }}" },
      scope,
      filters,
      definition,
      ...lookups,
    });
    expect(resolved).toEqual({
      subject: { systems: ["s2", "s1"] },
      source: "the systems of artifacts.mirror.incident",
    });
    // The artifact name defaults to the type's id.
    expect(
      resolveSetSubject({ config: { from: "{{ artifacts.mirror }}" }, scope, filters, definition, ...lookups }),
    ).toMatchObject({ subject: { systems: ["s2", "s1"] } });
  });

  it("explains a from that names no artifact, an unknown step or a missing artifact", () => {
    const run = (from: string, withScope: Record<string, unknown> = scope) =>
      resolveSetSubject({ config: { from }, scope: withScope, filters, definition, ...lookups });
    expect(run("{{ trigger.payload.systemIds }}")).toMatchObject({
      problem: expect.stringContaining("must name an artifact"),
    });
    expect(run("{{ artifacts.nope.incident }}")).toMatchObject({
      problem: expect.stringContaining('step "nope"'),
    });
    expect(run("{{ artifacts.mirror.incident }}", { ...scope, artifacts: {} })).toMatchObject({
      problem: expect.stringContaining("has not produced it yet"),
    });
  });

  it("renders a list of systems; a whole expression may yield a list", () => {
    expect(
      resolveSetSubject({
        config: { systems: ["{{ trigger.payload.systemIds }}", "s9"] },
        scope,
        filters,
        definition,
        ...lookups,
      }),
    ).toEqual({ subject: { systems: ["s7", "s9"] }, source: "the listed systems" });
  });

  it("subjectOfArtifact reads only fields marked as system refs", () => {
    const type = artifactTypes.getArtifactType("incident.incident")!;
    expect(
      subjectOfArtifact({ artifactType: type, data: { id: "s-not-a-ref", title: "t", systemIds: ["a"] } }),
    ).toEqual({ systems: ["a"] });
  });
});
