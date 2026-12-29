import { describe, expect, it } from "bun:test";
import { AssertionSetInputSchema, AssertionSetSchema, readAssertionSet, readStoredRules } from "./model";

/** Rules 0.149 accepted, with the keys healthcheck migrations 0026 and 0029 add. */
const added = { id: "m0123abc", optional: false, severity: "unhealthy", expectedType: "any" };
const legacy = { ...added, legacyComparison: true };

describe("rules stored before 1.0", () => {
  it.each([
    ["a long value", { ...legacy, field: "body", operator: "equals", value: "x".repeat(2500) }],
    ["a long path", { ...legacy, field: "body", jsonPath: `$.${"a".repeat(600)}`, operator: "isTrue" }],
    ["an empty field", { ...legacy, field: "", operator: "equals", value: "x" }],
  ])("keep %s as it is", (_name, rule) => {
    expect(readStoredRules([rule])).toEqual([rule] as never[]);
  });

  it("compare an object value by its text, as 0.x did", () => {
    const rules = readStoredRules([
      { ...legacy, field: "body", jsonPath: "$.a", operator: "equals", value: { a: 1 } },
      { ...legacy, field: "body", jsonPath: "$.a", operator: "equals", value: [1, 2] },
    ]);
    expect(rules).toMatchObject([
      { id: "m0123abc", value: "[object Object]", legacyComparison: true },
      { value: "1,2" },
    ]);
  });

  it("stay in the set when their operator does not exist", () => {
    const [rule] = readStoredRules([{ ...added, field: "statusCode", operator: "eq", value: 200 }]);
    expect(rule).toMatchObject({ id: "m0123abc", field: "statusCode", value: 200 });
    expect(rule).toHaveProperty("unreadable", '"eq" is not a comparison; choose one or remove the rule');
  });

  it("always fit the schema the API answers with", () => {
    const stored = [
      { ...legacy, field: "body", operator: "equals", value: { a: 1 } },
      { ...added, field: "body", operator: "eq" },
      { kind: "group", mode: "sometimes", rules: [] },
      "text",
      null,
      ...Array.from({ length: 150 }, () => ({ field: "statusCode", operator: "equals", value: 200 })),
    ];
    const rules = readStoredRules(stored);
    expect(rules).toHaveLength(stored.length);
    expect(AssertionSetInputSchema.safeParse(rules).success).toBe(true);
    expect(AssertionSetSchema.safeParse(readAssertionSet(stored)).success).toBe(true);
  });
});
