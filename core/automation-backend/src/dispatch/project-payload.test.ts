/**
 * `projectPayload`: a hook-backed trigger can shape the run's
 * `trigger.payload` per automation (with that automation's trigger config),
 * after `evaluateConfig` passed.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineHook, Versioned } from "@checkstack/backend-api";
import { SYSTEM_ACTOR } from "@checkstack/common";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { createActionRegistry } from "../action-registry";
import { createTriggerRegistry } from "../trigger-registry";
import type { AutomationStore } from "../automation-store";
import { defineTrigger, type TriggerDefinition } from "@checkstack/automation-backend-api";
import { handleTriggerFiring } from "./trigger-subscriber";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import type { LoadedAutomation } from "./types";

type Payload = { value: number; band?: string };

function setup({ project }: { project: TriggerDefinition<Payload, { threshold: number }>["projectPayload"] }) {
  const triggers = createTriggerRegistry();
  const payloadSchema = z.object({ value: z.number(), band: z.string().optional() });
  triggers.register(
    defineTrigger({ category: "Test",
      id: "measured",
      label: "Measured",
      payloadSchema,
      config: new Versioned({ version: 1, schema: z.object({ threshold: z.number().min(0).max(1000).describe("Threshold") }) }),
      hook: defineHook({ plugin: { pluginId: "test" }, id: "measured", payload: payloadSchema }),
      evaluateConfig: ({ payload }) => payload.value >= 0,
      projectPayload: project,
    }),
    testPlugin,
  );
  const actions = createActionRegistry();
  const rec = makeRecordingAction();
  actions.register(rec.definition, testPlugin);
  const { deps } = makeDispatchDeps({ actions, triggers });

  const automation = (id: string, threshold: number): LoadedAutomation => ({
    id,
    name: id,
    status: "enabled",
    runAs: "app",
    definition: AutomationDefinitionSchema.parse({
      name: id,
      triggers: [{ event: "test.measured", config: { threshold } }],
      actions: [{ action: "test.record", config: { value: `${id}:{{ trigger.payload.band }}` } }],
      mode: "parallel",
    }),
  });
  const automations = [automation("low", 5), automation("high", 50)];
  const store = {
    findEnabledByTriggerEvent: async () => automations,
  } as unknown as AutomationStore;

  const fire = (value: number) =>
    handleTriggerFiring({
      deps,
      automationStore: store,
      qualifiedEventId: "test.measured",
      triggerPayload: { value },
      actor: SYSTEM_ACTOR,
      contextKey: null,
    });
  return { rec, fire };
}

describe("trigger projectPayload", () => {
  it("projects the payload per automation, using that automation's config", async () => {
    const { rec, fire } = setup({
      project: ({ payload: p, config }) => ({ ...p, band: p.value >= config.threshold ? "above" : "below" }),
    });
    await fire(10);
    expect(rec.calls.map((c) => c.value).toSorted()).toEqual(["high:below", "low:above"]);
  });

  it("skips the firing when the projection throws", async () => {
    const { rec, fire } = setup({
      project: () => {
        throw new Error("boom");
      },
    });
    await fire(10);
    expect(rec.calls).toEqual([]);
  });
});
