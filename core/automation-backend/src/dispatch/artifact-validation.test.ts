/**
 * Produced artifacts are validated against their declared type's zod schema
 * before they are recorded or exposed as `artifacts.<id>.<name>`: an artifact
 * its own type rejects fails the step (an action bug), and so does a type that
 * was never registered (nothing to validate against).
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { createActionRegistry } from "../action-registry";
import { createArtifactTypeRegistry } from "../artifact-type-registry";
import { defineAction, defineArtifactType, type DefinedAction } from "@checkstack/automation-backend-api";
import { dispatchTrigger } from "./engine";
import { checkProducedArtifact } from "./artifact-validation";
import { makeDispatchDeps, testPlugin } from "./test-fixtures";
import type { LoadedAutomation } from "./types";

const ticketType = defineArtifactType({
  id: "ticket",
  label: "Ticket",
  schema: z.object({ key: z.string(), count: z.number() }),
});

/**
 * An action whose artifact is not known statically (like a script's output):
 * typed as producing `unknown`, so the RUNTIME validation is what is tested.
 */
function producingAction(artifact: unknown): DefinedAction {
  return defineAction<Record<string, never>, unknown>({ category: "Test",
    id: "make_ticket",
    label: "Make ticket",
    config: new Versioned({
      version: 1,
      schema: z.object({}),
    }),
    produces: ticketType,
    execute: async () => ({ success: true, artifact }),
  });
}

function automation(): LoadedAutomation {
  const definition = AutomationDefinitionSchema.parse({
    name: "Tickets",
    triggers: [{ event: "test.fired", id: "fired" }],
    actions: [{ id: "ticket", action: "test.make_ticket", config: {} }],
  });
  return { id: "auto-1", name: "Tickets", status: "enabled", definition, runAs: "app" };
}

async function run({
  artifact,
  registerType = true,
}: {
  artifact: unknown;
  registerType?: boolean;
}) {
  const actions = createActionRegistry();
  actions.register(producingAction(artifact), testPlugin);
  const artifactTypes = createArtifactTypeRegistry();
  if (registerType) artifactTypes.register(ticketType, testPlugin);
  const { deps, artifacts, runs } = makeDispatchDeps({ actions, artifactTypes });
  const result = await dispatchTrigger(deps, {
    automation: automation(),
    triggerId: "fired",
    triggerEventId: "test.fired",
    payload: {},
    contextKey: null,
  });
  const steps = runs.steps;
  return { result, artifacts: artifacts.artifacts, steps };
}

describe("produced artifact validation (engine)", () => {
  it("records an artifact that matches its type", async () => {
    const { result, artifacts } = await run({ artifact: { key: "OPS-1", count: 2 } });
    expect(result.status).toBe("success");
    expect(artifacts.map((a) => a.data)).toEqual([{ key: "OPS-1", count: 2 }]);
  });

  it("fails the step and records nothing when the artifact violates its type", async () => {
    const { result, artifacts, steps } = await run({ artifact: { key: 42 } });
    expect(result.status).toBe("failed");
    expect(artifacts).toEqual([]);
    const failed = steps.find((s) => s.status === "failed");
    expect(failed?.errorMessage).toContain('"test.make_ticket"');
    expect(failed?.errorMessage).toContain('"test.ticket"');
    expect(failed?.errorMessage).toContain("key:");
    expect(failed?.errorMessage).toContain("count:");
  });

  it("fails the step when the produced type is not registered", async () => {
    const { result, artifacts, steps } = await run({
      artifact: { key: "OPS-1", count: 1 },
      registerType: false,
    });
    expect(result.status).toBe("failed");
    expect(artifacts).toEqual([]);
    expect(steps.find((s) => s.status === "failed")?.errorMessage).toContain(
      "not registered",
    );
  });
});

describe("checkProducedArtifact", () => {
  const artifactTypes = createArtifactTypeRegistry();
  artifactTypes.register(ticketType, testPlugin);

  it("returns the data unchanged on success (validation is not a transform)", () => {
    const data = { key: "A-1", count: 1, extra: "kept" };
    expect(
      checkProducedArtifact({
        artifactTypes,
        actionId: "test.make_ticket",
        artifactType: "test.ticket",
        data,
      }),
    ).toEqual({ ok: true, data });
  });

  it("rejects a non-object artifact", () => {
    const checked = checkProducedArtifact({
      artifactTypes,
      actionId: "test.make_ticket",
      artifactType: "test.ticket",
      data: "nope",
    });
    expect(checked.ok).toBe(false);
  });
});

describe("artifact type registration", () => {
  it("rejects a non-object schema, so validation can never be a no-op", () => {
    const registry = createArtifactTypeRegistry();
    expect(() =>
      registry.register(
        defineArtifactType({ id: "loose", label: "Loose", schema: z.unknown() }),
        testPlugin,
      ),
    ).toThrow(/zod object schema/);
  });
});
