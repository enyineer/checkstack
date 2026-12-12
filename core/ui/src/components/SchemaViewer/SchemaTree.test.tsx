import { describe, expect, it } from "bun:test";
import { buildSchemaTree } from "@checkstack/common";
import { enumSource } from "./SchemaTree";

describe("enumSource", () => {
  it("lists a field's own allowed values", () => {
    const node = buildSchemaTree({
      schema: { type: "string", enum: ["read", "mutate"] },
    });
    expect(enumSource(node)?.enumValues).toEqual(["read", "mutate"]);
  });

  it("lists the allowed values of an array of enum values", () => {
    const node = buildSchemaTree({
      schema: {
        type: "array",
        items: { type: "string", enum: ["chat", "mcp", "automation"] },
      },
    });
    expect(enumSource(node)?.enumValues).toEqual(["chat", "mcp", "automation"]);
  });

  it("has nothing to list for a plain string or an array of strings", () => {
    expect(enumSource(buildSchemaTree({ schema: { type: "string" } }))).toBeUndefined();
    expect(
      enumSource(
        buildSchemaTree({ schema: { type: "array", items: { type: "string" } } }),
      ),
    ).toBeUndefined();
  });
});
