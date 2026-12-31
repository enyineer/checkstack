import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  AutomationDefinitionSchema,
  AutomationSchema,
  StoredAutomationDefinitionSchema,
} from "./schemas";

const long = "x".repeat(300_000);
const step = (config: Record<string, unknown> = {}) => ({ action: "test.log", config });

function definition(changes: Record<string, unknown> = {}) {
  return {
    name: "A",
    triggers: [{ event: "test.fired" }],
    conditions: [],
    actions: [step()],
    ...changes,
  };
}

describe("StoredAutomationDefinitionSchema", () => {
  const beyondLimits = {
    "a long description": definition({ description: long }),
    "a long expression": definition({ conditions: [{ and: [`trigger.a == "${long}"`] }] }),
    "many steps": definition({ actions: Array.from({ length: 5000 }, () => step()) }),
    "a long expression deep in the steps": definition({
      actions: [
        { parallel: [{ sequence: [{ repeat: { for_each: long, sequence: [step()] } }] }] },
      ],
    }),
  };
  for (const [what, input] of Object.entries(beyondLimits)) {
    it(`loads ${what}, which cannot be saved anymore`, () => {
      expect(AutomationDefinitionSchema.safeParse(input).success).toBe(false);
      const stored = StoredAutomationDefinitionSchema.safeParse(input);
      expect(stored.error).toBeUndefined();
    });
  }

  it("is what the API returns", () => {
    expect(AutomationSchema.shape.definition).toBe(StoredAutomationDefinitionSchema);
  });

  it("reads everything else exactly like the schema of a save", () => {
    const valid = definition({ actions: [step({ a: 1 }), { delay: { seconds: 1 } }] });
    expect(StoredAutomationDefinitionSchema.parse(valid)).toEqual(
      AutomationDefinitionSchema.parse(valid),
    );
    for (const invalid of [
      definition({ name: "" }),
      definition({ mode: "sometimes" }),
      definition({ actions: [{ sequence: [{ delay: { seconds: "x" } }] }] }),
      definition({ conditions: ["{{ trigger.a }}"] }),
    ]) {
      expect(StoredAutomationDefinitionSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("has a JSON Schema with the same descriptions", () => {
    const json = JSON.stringify(z.toJSONSchema(StoredAutomationDefinitionSchema, { io: "input" }));
    const strict = JSON.stringify(z.toJSONSchema(AutomationDefinitionSchema, { io: "input" }));
    expect(json).not.toContain("maxLength");
    expect(json.split('"description"').length).toBe(strict.split('"description"').length);
  });
});
