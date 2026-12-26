/**
 * Type-level tests for the automation registry helpers (`defineAction`,
 * `defineTrigger`, `defineEntityTrigger`, `defineOutcome`). Each
 * `@ts-expect-error` line is a shape mismatch the compiler MUST reject; if a
 * helper loosens its typing the directive becomes unused and `bun run
 * typecheck` fails. The runtime assertions only keep bun's runner happy and
 * check the erased forms still register.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  entityKind,
  testPluginMetadata,
  defineHook,
  Versioned,
} from "@checkstack/common";

import { defineAction, defineArtifactType, defineTrigger, type DefinedAction, type DefinedTrigger } from "@checkstack/automation-backend-api";
import { defineEntityTrigger } from "@checkstack/automation-backend-api";
import { defineEntityType } from "@checkstack/automation-backend-api";
import { defineOutcome, type DefinedOutcome } from "@checkstack/automation-backend-api";
import { createActionRegistry } from "./action-registry";
import { createTriggerRegistry } from "./trigger-registry";
import { createOutcomeRegistry } from "./outcomes/outcome-registry";

const windowArtifactType = defineArtifactType({
  id: "window",
  label: "Window",
  schema: z.object({ maintenanceId: z.string(), title: z.string() }),
});

const config = new Versioned({
  version: 1,
  schema: z.object({ systemId: z.string().max(200).describe("System") }),
});

const typedEntity = defineEntityType({
  kind: entityKind("typing-test"),
  state: z.object({ status: z.enum(["open", "closed"]), systemIds: z.array(z.string()) }),
});

describe("defineAction typing", () => {
  it("accepts an artifact of the produced type", () => {
    const action = defineAction({ category: "Test",
      id: "close",
      label: "Close",
      config,
      produces: windowArtifactType,
      execute: async ({ config: c }) => ({
        ok: true,
        artifact: { maintenanceId: c.systemId, title: "t" },
      }),
    });
    const erased: DefinedAction = action;
    const registry = createActionRegistry();
    registry.register(erased, testPluginMetadata({ pluginId: "typing" }));
    expect(registry.getAction("typing.close")?.produces).toBe("typing.window");
  });

  it("rejects an artifact that does not match `produces`", () => {
    defineAction({
      id: "close_wrong",
      label: "Close",
      config,
      produces: windowArtifactType,
      // The bug that motivated the rule: a different shape than declared.
      // @ts-expect-error -- `closedMaintenanceIds` is not a window artifact
      execute: async ({ config: c }) => ({
        ok: true,
        artifact: { systemId: c.systemId, closedMaintenanceIds: ["m-1"] },
      }),
    });
    expect(true).toBe(true);
  });

  it("rejects an artifact from an action that produces nothing", () => {
    defineAction({
      id: "no_produces",
      label: "No artifact",
      config,
      // @ts-expect-error -- no `produces`, so no artifact may be returned
      execute: async () => ({ ok: true, artifact: { anything: 1 } }),
    });
    expect(true).toBe(true);
  });

  it("rejects reading a config field the schema does not declare", () => {
    defineAction({ category: "Test",
      id: "bad_config",
      label: "Bad config",
      config,
      execute: async ({ config: c }) => {
        // @ts-expect-error -- `incidentId` is not in the config schema
        void c.incidentId;
        return { ok: true };
      },
    });
    expect(true).toBe(true);
  });

  it("refuses a plain object at the registry boundary", () => {
    const registry = createActionRegistry();
    registry.register(
      // @ts-expect-error -- only a `defineAction` result is accepted
      { id: "raw", label: "Raw", config, execute: async () => ({ ok: true }) },
      { pluginId: "typing" },
    );
    expect(registry.hasAction("typing.raw")).toBe(true);
  });
});

describe("defineTrigger typing", () => {
  const payloadSchema = z.object({ incidentId: z.string() });

  it("types contextKey from payloadSchema and registers erased", () => {
    const trigger = defineTrigger({ category: "Test",
      id: "opened",
      label: "Opened",
      payloadSchema,
      hook: defineHook({ plugin: { pluginId: "typing" }, id: "opened", payload: payloadSchema }),
      contextKey: ({ payload: p }) => p.incidentId,
    });
    const erased: DefinedTrigger = trigger;
    const registry = createTriggerRegistry();
    registry.register(erased, testPluginMetadata({ pluginId: "typing" }));
    expect(registry.hasTrigger("typing.opened")).toBe(true);
  });

  it("rejects a contextKey reading a field the payload does not declare", () => {
    defineTrigger({ category: "Test",
      id: "opened_wrong",
      label: "Opened",
      payloadSchema,
      hook: defineHook({ plugin: { pluginId: "typing" }, id: "opened2", payload: payloadSchema }),
      // @ts-expect-error -- `systemId` is not in the payload schema
      contextKey: ({ payload: p }) => p.systemId,
    });
    expect(true).toBe(true);
  });

  it("rejects a hook whose payload does not satisfy payloadSchema", () => {
    defineTrigger({
      id: "hook_mismatch",
      label: "Mismatch",
      payloadSchema,
      // @ts-expect-error -- the hook emits `{ systemId }`, the trigger documents `{ incidentId }`
      hook: defineHook({
        plugin: { pluginId: "typing" },
        id: "mismatch",
        payload: z.object({ systemId: z.string() }),
      }),
    });
    expect(true).toBe(true);
  });

  it("rejects a setup that fires a payload of the wrong shape", () => {
    defineTrigger({ category: "Test",
      id: "setup_mismatch",
      label: "Mismatch",
      payloadSchema,
      setup: async ({ fire }) => {
        // @ts-expect-error -- `fire` takes the declared payload
        await fire({ systemId: "s" });
        return async () => {};
      },
    });
    expect(true).toBe(true);
  });
});

describe("defineEntityTrigger typing", () => {
  const payloadSchema = z.object({ incidentId: z.string(), status: z.string() });

  it("types toPayload and when from the entity state and payload schema", () => {
    const trigger = defineEntityTrigger({ category: "Test",
      entity: typedEntity,
      id: "closed",
      label: "Closed",
      description: "Closed",
      payloadSchema,
      toPayload: (changed) => ({
        incidentId: changed.id,
        status: changed.next?.status ?? "closed",
      }),
      when: (changed) => changed.next?.status === "closed",
    });
    expect(trigger.id).toBe("closed");
  });

  it("rejects a toPayload that does not match payloadSchema", () => {
    defineEntityTrigger({
      entity: typedEntity,
      id: "closed_wrong",
      label: "Closed",
      description: "Closed",
      payloadSchema,
      // @ts-expect-error -- `incidentId` is missing from the mapped payload
      toPayload: (changed) => ({ id: changed.id, status: "closed" }),
      when: () => true,
    });
    expect(true).toBe(true);
  });

  it("rejects reading a field the entity state does not have", () => {
    defineEntityTrigger({ category: "Test",
      entity: typedEntity,
      id: "closed_state",
      label: "Closed",
      description: "Closed",
      payloadSchema,
      toPayload: (changed) => ({ incidentId: changed.id, status: "x" }),
      // @ts-expect-error -- `severity` is not in the entity state
      when: (changed) => changed.next?.severity === "critical",
    });
    expect(true).toBe(true);
  });
});

describe("defineOutcome typing", () => {
  const paramsSchema = z.object({ onlyOpen: z.boolean().default(true).describe("Only open") });

  it("types state from the entity and params from the params schema", () => {
    const outcome: DefinedOutcome = defineOutcome({
      entity: typedEntity,
      shape: "state",
      id: "typing_open",
      domain: "typing",
      label: "Typing open",
      targetDimensions: ["systems"],
      latestInstanceFor: async ({ systemId }) => systemId,
      params: new Versioned({ version: 1, schema: paramsSchema }),
      anchor: ({ state }) => ({ systemIds: state.systemIds }),
      holds: ({ state, params }) => params.onlyOpen && state.status === "open",
    });
    const registry = createOutcomeRegistry();
    registry.register(outcome, testPluginMetadata({ pluginId: "typing" }));
    expect(outcome.entityKind).toBe(entityKind("typing-test"));
  });

  it("rejects an outcome reading a field not in its entity state", () => {
    defineOutcome({
      entity: typedEntity,
      shape: "state",
      id: "typing_wrong",
      domain: "typing",
      label: "Typing wrong",
      targetDimensions: ["systems"],
      latestInstanceFor: async ({ systemId }) => systemId,
      anchor: ({ state }) => ({ systemIds: state.systemIds }),
      // @ts-expect-error -- `severity` is not in the entity state
      holds: ({ state }) => state.severity === "critical",
    });
    expect(true).toBe(true);
  });

  it("rejects an event outcome reading a field not in its entity state", () => {
    defineOutcome({
      entity: typedEntity,
      shape: "event",
      id: "typing_event_wrong",
      domain: "typing",
      label: "Typing event wrong",
      targetDimensions: ["systems"],
      latestInstanceFor: async ({ systemId }) => systemId,
      anchor: ({ state }) => ({ systemIds: state.systemIds }),
      // @ts-expect-error -- `severity` is not in the entity state
      matches: ({ changed }) => changed.next?.severity === "critical",
    });
    expect(true).toBe(true);
  });

  it("validates the state before the typed callback sees it", () => {
    const outcome = defineOutcome({
      entity: typedEntity,
      shape: "state",
      id: "typing_parse",
      domain: "typing",
      label: "Typing parse",
      targetDimensions: ["systems"],
      latestInstanceFor: async ({ systemId }) => systemId,
      anchor: ({ state }) => ({ systemIds: state.systemIds }),
      holds: ({ state }) => state.status === "open",
    });
    if (outcome.shape !== "state") throw new Error("expected a state outcome");
    expect(
      outcome.holds({ state: { status: "open", systemIds: [] }, params: {} }),
    ).toBe(true);
    expect(() =>
      outcome.holds({ state: { status: "bogus" }, params: {} }),
    ).toThrow(/state schema/);
  });
});

describe("defineArtifactType closesWhen typing", () => {
  const schema = z.object({ ticketId: z.string(), count: z.number() });

  it("types idField from the artifact schema and isClosed from the entity state", () => {
    const type = defineArtifactType({
      id: "ticket",
      label: "Ticket",
      schema,
      closesWhen: {
        entity: typedEntity,
        idField: "ticketId",
        description: "when the ticket closes",
        isClosed: (state) => state === null || state.status === "closed",
      },
    });
    expect(type.lifecycle?.entityKind).toBe(typedEntity.kind);
    expect(type.lifecycle?.isClosed({ status: "closed", systemIds: [] })).toBe(true);
    expect(type.lifecycle?.isClosed({ status: "open", systemIds: [] })).toBe(false);
    // A state the entity schema rejects never closes the artifact.
    expect(type.lifecycle?.isClosed({ status: "bogus" })).toBe(false);
    expect(type.lifecycle?.isClosed(null)).toBe(true);
  });

  it("rejects an idField that is not a string field of the artifact", () => {
    defineArtifactType({
      id: "ticket",
      label: "Ticket",
      schema,
      closesWhen: {
        entity: typedEntity,
        // @ts-expect-error - `count` is a number field, not an entity id.
        idField: "count",
        description: "never",
        isClosed: () => false,
      },
    });
    defineArtifactType({
      id: "ticket",
      label: "Ticket",
      schema,
      closesWhen: {
        entity: typedEntity,
        // @ts-expect-error - `missing` is not a field of the artifact.
        idField: "missing",
        description: "never",
        isClosed: () => false,
      },
    });
    expect(true).toBe(true);
  });

  it("rejects a state check the entity's state cannot satisfy", () => {
    defineArtifactType({
      id: "ticket",
      label: "Ticket",
      schema,
      closesWhen: {
        entity: typedEntity,
        idField: "ticketId",
        description: "never",
        // @ts-expect-error - "resolved" is not a status of the entity.
        isClosed: (state) => state?.status === "resolved",
      },
    });
    expect(true).toBe(true);
  });
});
