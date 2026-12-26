import { describe, expect, it } from "bun:test";
import { fieldHint, isMarkedOptional } from "./fieldRow.logic";
import type { JsonSchemaProperty } from "./types";

const text: JsonSchemaProperty = { type: "string" };

describe("isMarkedOptional", () => {
  it("marks a field that may stay empty beside one that may not", () => {
    const schema = { properties: { url: text, note: text }, required: ["url"] };
    expect(isMarkedOptional({ key: "note", schema })).toBe(true);
    expect(isMarkedOptional({ key: "url", schema })).toBe(false);
  });

  it("says nothing when no field is required", () => {
    expect(isMarkedOptional({ key: "a", schema: { properties: { a: text, b: text } } })).toBe(false);
  });

  it("leaves switches, defaults and More options alone", () => {
    const properties: Record<string, JsonSchemaProperty> = {
      url: text,
      on: { type: "boolean" },
      timeout: { type: "number", default: 30 },
      extra: { ...text, "x-advanced": true },
    };
    for (const key of ["on", "timeout", "extra"]) {
      expect(isMarkedOptional({ key, schema: { properties, required: ["url"] } })).toBe(false);
    }
  });

  it("makes no claim about a field that only some choices show", () => {
    const properties: Record<string, JsonSchemaProperty> = {
      url: text,
      signIn: { ...text, enum: ["apiKey", "password"] },
      apiKey: { ...text, "x-hidden-when": { signIn: ["password"] } },
    };
    expect(isMarkedOptional({ key: "apiKey", schema: { properties, required: ["url"] } })).toBe(false);
  });
});

describe("fieldHint", () => {
  it("adds the range to the description, unless it names both limits", () => {
    expect(fieldHint({ description: "How many jobs run", range: "1 to 50." })).toBe("How many jobs run. 1 to 50.");
    expect(fieldHint({ description: "From 1 to 50 jobs.", range: "1 to 50." })).toBe("From 1 to 50 jobs.");
    expect(fieldHint({ description: undefined, range: "1 to 50." })).toBe("1 to 50.");
    expect(fieldHint({ description: undefined })).toBeUndefined();
  });
});
