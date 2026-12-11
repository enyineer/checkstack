import { describe, expect, test } from "bun:test";
import {
  enumFieldsOf,
  isActionDefinition,
  isTriggerDefinition,
} from "./automation-config-enums.logic.ts";

describe("enumFieldsOf", () => {
  test("lists top-level string enums, also behind an optional wrapper", () => {
    expect(
      enumFieldsOf({
        jsonSchema: {
          properties: {
            method: { type: "string", enum: ["POST", "PUT"] },
            status: { anyOf: [{ type: "string", enum: ["a", "b"] }, { type: "null" }] },
            single: { type: "string", enum: ["only"] },
            count: { type: "number" },
          },
        },
      }),
    ).toEqual(["method", "status"]);
  });

  test("tolerates a missing schema", () => {
    expect(enumFieldsOf({ jsonSchema: undefined })).toEqual([]);
  });
});

describe("definition detection", () => {
  test("tells actions and triggers apart", () => {
    const action = { label: "A", config: { schema: {} }, execute: () => {} };
    const trigger = { label: "T", payloadSchema: {}, setup: () => {} };
    expect(isActionDefinition(action)).toBe(true);
    expect(isTriggerDefinition(action)).toBe(false);
    expect(isTriggerDefinition(trigger)).toBe(true);
    expect(isActionDefinition(trigger)).toBe(false);
  });
});
