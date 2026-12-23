import { describe, expect, it } from "bun:test";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { fillStepDefaults } from "./fill-defaults.logic";

const definition = AutomationDefinitionSchema.parse({
  name: "Notify",
  triggers: [{ event: "a.b", config: {} }],
  conditions: [],
  actions: [
    { action: "x.send", config: { text: "hi" } },
    { sequence: [{ action: "x.send", config: { text: "hi" } }, { action: "y.other", config: { text: "hi" } }] },
    { action: "x.send", config: { text: "edited" } },
  ],
  mode: "single",
});
const fill = (config: Record<string, unknown>) => ("retries" in config ? config : { ...config, retries: 3 });

describe("fillStepDefaults", () => {
  it("fills every step of the type with the same settings, nested ones too, and no other", () => {
    const next = fillStepDefaults({
      definition,
      step: { typeKey: "action", type: "x.send", config: { text: "hi" } },
      fill,
    });
    expect(next.actions[0]).toMatchObject({ config: { text: "hi", retries: 3 } });
    expect(next.actions[1]).toMatchObject({
      sequence: [{ config: { text: "hi", retries: 3 } }, { config: { text: "hi" } }],
    });
    expect(JSON.stringify(next.actions[1])).toContain('"y.other","config":{"text":"hi"}');
    expect(next.actions[2]).toBe(definition.actions[2]!);
    expect(next.triggers).toBe(definition.triggers);
  });

  it("gives the same object back when nothing is missing", () => {
    expect(
      fillStepDefaults({
        definition,
        step: { typeKey: "event", type: "a.b", config: {} },
        fill: (config) => config,
      }),
    ).toBe(definition);
  });
});
