import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { configString } from "./zod-config";
import { toJsonSchema } from "./schema-utils";

describe("toJsonSchema config metadata on primitive array items", () => {
  it("carries x-options-resolver onto each item of a string array", () => {
    const schema = z.object({
      systemIds: z
        .array(configString({ "x-options-resolver": "catalog.systems", "x-searchable": true }))
        .min(1),
    });
    const json = toJsonSchema(schema) as {
      properties: { systemIds: { items: Record<string, unknown> } };
    };
    expect(json.properties.systemIds.items["x-options-resolver"]).toBe("catalog.systems");
    expect(json.properties.systemIds.items["x-searchable"]).toBe(true);
  });

  it("still applies metadata to object properties", () => {
    const json = toJsonSchema(
      z.object({ id: configString({ "x-options-resolver": "r" }).optional() }),
    ) as { properties: { id: Record<string, unknown> } };
    expect(json.properties.id["x-options-resolver"]).toBe("r");
  });
});
