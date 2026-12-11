import { describe, expect, test } from "bun:test";
import type { AssertableFieldDto } from "@checkstack/common";
import {
  assertionsAreValid,
  changeRuleField,
  changeRuleOperator,
  duplicateRuleIndexes,
  groupSummary,
  itemKey,
  nextRuleId,
  operatorOptionsForField,
  ruleSentence,
  seedRule,
  validateRuleDraft,
  valueInputKind,
  type AssertionItemInput,
  type GroupInput,
} from "./assertion-builder.logic";

/** Assertable fields modeled on the HTTP request collector's contract. */
const ASSERTABLE: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", kind: "number" },
  { field: "responseTimeMs", label: "Response time", kind: "duration", unit: "ms" },
  { field: "body", label: "Body", kind: "json" },
  { field: "ok", label: "OK", kind: "boolean" },
  { field: "status", label: "Serving status", kind: "enum", enumLabels: { SERVING: "Serving", NOT_SERVING: "Not serving" } },
  { field: "contentType", label: "Content type", kind: "string" },
];

const group: GroupInput = {
  kind: "group",
  id: "g1",
  mode: "any",
  rules: [
    { id: "a", field: "statusCode", operator: "equals", value: 200 },
    { id: "b", field: "statusCode", operator: "equals", value: 204 },
  ],
};

describe("operators and value inputs", () => {
  test("operators come from operatorsForKind, worded as a sentence", () => {
    const options = operatorOptionsForField({ field: ASSERTABLE[1]! });
    expect(options[0]).toEqual({ value: "equals", label: "is" });
    expect(options.map((option) => option.label)).toContain("is less than");
  });

  test("value input follows the field kind and operator", () => {
    expect(valueInputKind({ field: ASSERTABLE[0], operator: "equals" })).toBe("number");
    expect(valueInputKind({ field: ASSERTABLE[0], operator: "exists" })).toBe("none");
    expect(valueInputKind({ field: ASSERTABLE[3], operator: "equals" })).toBe("boolean");
    expect(valueInputKind({ field: ASSERTABLE[4], operator: "equals" })).toBe("enum");
    expect(valueInputKind({ field: ASSERTABLE[5], operator: "lengthEquals" })).toBe("number");
    expect(valueInputKind({ field: ASSERTABLE[5], operator: "contains" })).toBe("text");
  });
});

describe("rule ids and keys", () => {
  test("a seeded rule gets a fresh id and the first field's first operator", () => {
    const items: AssertionItemInput[] = [{ id: "rule-2", field: "ok", operator: "isTrue" }, group];
    const seeded = seedRule({ assertable: ASSERTABLE, items });
    expect(seeded).toEqual({
      id: "rule-3",
      field: "statusCode",
      operator: "equals",
      severity: "unhealthy",
      optional: false,
    });
  });

  test("nextRuleId skips ids used by group members too", () => {
    expect(nextRuleId({ items: [{ kind: "group", id: "g", mode: "all", rules: [{ id: "rule-2", field: "x", operator: "exists" }] }] })).toBe("rule-3");
  });

  test("keys are rule ids; a legacy id-less rule keys by position", () => {
    expect(itemKey({ item: { id: "r1", field: "x", operator: "exists" }, index: 3 })).toBe("r1");
    expect(itemKey({ item: { field: "x", operator: "exists" }, index: 3 })).toBe("position-3");
  });
});

describe("editing a rule", () => {
  test("changing the field keeps the id, severity and a fitting operator, drops value and path", () => {
    const rule = { id: "r", field: "body", jsonPath: "$.a", operator: "equals" as const, value: "x", severity: "degraded" as const };
    expect(changeRuleField({ rule, field: ASSERTABLE[0]! })).toEqual({
      id: "r",
      field: "statusCode",
      operator: "equals",
      severity: "degraded",
    });
    expect(changeRuleField({ rule: { id: "r", field: "statusCode", operator: "lessThan" }, field: ASSERTABLE[3]! }).operator).toBe("isTrue");
  });

  test("a value-less operator drops the value", () => {
    expect(changeRuleOperator({ rule: { field: "body", operator: "equals", value: 1 }, operator: "exists" })).toEqual({
      field: "body",
      operator: "exists",
    });
  });
});

describe("validateRuleDraft", () => {
  test("accepts a complete rule", () => {
    expect(validateRuleDraft({ rule: { field: "statusCode", operator: "equals", value: 200 }, assertable: ASSERTABLE })).toBeUndefined();
    expect(validateRuleDraft({ rule: { field: "ok", operator: "isTrue" }, assertable: ASSERTABLE })).toBeUndefined();
  });

  test("names what is missing", () => {
    expect(validateRuleDraft({ rule: { field: "nope", operator: "equals", value: 1 }, assertable: ASSERTABLE })).toBe("Pick a field to check");
    expect(validateRuleDraft({ rule: { field: "ok", operator: "contains", value: "x" }, assertable: ASSERTABLE })).toBe("Pick a condition");
    expect(validateRuleDraft({ rule: { field: "statusCode", operator: "equals" }, assertable: ASSERTABLE })).toBe("Enter a value to compare against");
    expect(validateRuleDraft({ rule: { field: "body", operator: "exists" }, assertable: ASSERTABLE })).toBe("Enter a JSONPath expression, e.g. $.status");
  });

  test("runs the shared set validation (a non-numeric value on a numeric operator)", () => {
    expect(validateRuleDraft({ rule: { field: "responseTimeMs", operator: "lessThan", value: "fast" }, assertable: ASSERTABLE })).toBeString();
  });
});

describe("sets", () => {
  test("groups never block validity and are skipped by duplicate detection", () => {
    const items: AssertionItemInput[] = [
      { id: "1", field: "statusCode", operator: "equals", value: 200 },
      group,
      { id: "2", field: "statusCode", operator: "equals", value: 200 },
    ];
    expect([...duplicateRuleIndexes({ items })]).toEqual([2]);
    expect(assertionsAreValid({ items, assertable: ASSERTABLE })).toBe(true);
    expect(assertionsAreValid({ items: [{ field: "statusCode", operator: "equals" }], assertable: ASSERTABLE })).toBe(false);
  });

  test("a read-only group summary words each member", () => {
    expect(groupSummary({ group, assertable: ASSERTABLE })).toEqual({
      heading: "Any of",
      rules: ["Status code is 200", "Status code is 204"],
    });
    expect(ruleSentence({ rule: { field: "responseTimeMs", operator: "lessThan", value: 500 }, assertable: ASSERTABLE })).toBe(
      "Response time is less than 500 ms",
    );
    expect(ruleSentence({ rule: { field: "body", jsonPath: "$.ok", operator: "isTrue" }, assertable: ASSERTABLE })).toBe(
      "Body at $.ok is true",
    );
  });
});
