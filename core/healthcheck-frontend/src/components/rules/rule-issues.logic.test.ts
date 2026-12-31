import { describe, expect, it } from "bun:test";
import type { AssertableFieldDto } from "@checkstack/common";
import {
  blurKey,
  collectRuleIssues,
  controlHasInput,
  duplicateRuleKeys,
  indexIssues,
  isIssueVisible,
  toCheckableSet,
} from "./rule-issues.logic";
import type { AssertionItemInput } from "./rule-tree.logic";

const assertable: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" },
  { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" },
];

describe("collectRuleIssues", () => {
  it("is empty for a complete set", () => {
    const items: AssertionItemInput[] = [
      { id: "a", field: "statusCode", operator: "equals", value: 200 },
      { kind: "group", id: "g", mode: "any", rules: [{ id: "b", field: "body", jsonPath: "$.ok", operator: "isTrue" }] },
    ];
    expect(collectRuleIssues({ items, assertable })).toEqual([]);
  });

  it("maps the shared validator's issues to rows and controls", () => {
    const items: AssertionItemInput[] = [
      { id: "a", field: "statusCode", operator: "lessThan" },
      {
        kind: "group",
        id: "g",
        mode: "any",
        rules: [{ id: "b", field: "body", jsonPath: "status", operator: "matches", value: "(a)\\1" }],
      },
    ];
    const issues = collectRuleIssues({ items, assertable });
    expect(issues.map((issue) => `${issue.key}:${issue.control}`)).toEqual(["0:value", "1.0:jsonPath", "1.0:value"]);
    const index = indexIssues(issues);
    expect(index.get("0")?.get("value")).toBe("Enter the expected value.");
    expect(index.get("1.0")?.get("jsonPath")).toContain("starts with $");
  });

  it("says 'pick a field' for an empty field instead of the unknown-field message", () => {
    const issues = collectRuleIssues({ items: [{ id: "a", field: "", operator: "exists" }], assertable });
    expect(issues).toEqual([{ location: { index: 0 }, key: "0", control: "field", message: "Choose a field to check." }]);
  });

  it("flags a number operator with text and a many-valued path without a match mode", () => {
    const issues = collectRuleIssues({
      items: [
        { id: "a", field: "statusCode", operator: "lessThan", value: "fast" },
        { id: "b", field: "body", jsonPath: "$.items[*].ok", operator: "isTrue" },
      ],
      assertable,
    });
    expect(issues.map((issue) => `${issue.key}:${issue.control}`)).toEqual(["0:value", "1:match"]);
  });
});

describe("toCheckableSet", () => {
  it("fills defaults and fallback ids without dropping anything", () => {
    const set = toCheckableSet([{ field: "statusCode", operator: "exists" }]);
    expect(set[0]).toEqual({ id: "draft-0", field: "statusCode", operator: "exists", expectedType: "any", optional: false, severity: "unhealthy" });
  });
});

describe("validation timing", () => {
  const rule = { id: "a", field: "statusCode", operator: "lessThan" as const, value: "fast" };
  const formatIssue = { location: { index: 0 }, key: "0", control: "value" as const, message: "not a number" };

  it("shows nothing while typing on a fresh form", () => {
    expect(isIssueVisible({ issue: formatIssue, rule, showAllIssues: false, blurred: new Set() })).toBe(false);
  });

  it("shows a format error once its control was left", () => {
    const blurred = new Set([blurKey({ ruleId: "a", control: "value" })]);
    expect(isIssueVisible({ issue: formatIssue, rule, showAllIssues: false, blurred })).toBe(true);
  });

  it("never shows a missing value early, even after blur", () => {
    const empty = { id: "a", field: "statusCode", operator: "lessThan" as const };
    const blurred = new Set([blurKey({ ruleId: "a", control: "value" })]);
    expect(isIssueVisible({ issue: formatIssue, rule: empty, showAllIssues: false, blurred })).toBe(false);
    expect(isIssueVisible({ issue: formatIssue, rule: empty, showAllIssues: true, blurred: new Set() })).toBe(true);
  });

  it("keeps a row added after the latest attempt neutral until its control is left", () => {
    const empty = { id: "a", field: "statusCode", operator: "lessThan" as const };
    const missing = { location: { index: 0 }, key: "0", control: "value" as const, message: "Enter the expected value." };
    expect(isIssueVisible({ issue: missing, rule: empty, showAllIssues: true, blurred: new Set(), fresh: true })).toBe(false);
    // Leaving the empty value of a fresh row still does not flag a MISSING value...
    const blurred = new Set([blurKey({ ruleId: "a", control: "value" })]);
    expect(isIssueVisible({ issue: missing, rule: empty, showAllIssues: true, blurred, fresh: true })).toBe(false);
    // ...but a format error of what was typed shows once left.
    expect(isIssueVisible({ issue: formatIssue, rule, showAllIssues: true, blurred, fresh: true })).toBe(true);
    // Not fresh (the next attempt): everything shows.
    expect(isIssueVisible({ issue: missing, rule: empty, showAllIssues: true, blurred: new Set(), fresh: false })).toBe(true);
  });

  it("knows which controls hold typed input", () => {
    expect(controlHasInput({ rule: { ...rule, jsonPath: " " }, control: "jsonPath" })).toBe(false);
    expect(controlHasInput({ rule: { ...rule, jsonPath: "$.a" }, control: "jsonPath" })).toBe(true);
    expect(controlHasInput({ rule: { ...rule, match: "index", index: 0 }, control: "index" })).toBe(true);
    expect(controlHasInput({ rule, control: "operator" })).toBe(false);
    expect(controlHasInput({ rule: undefined, control: "value" })).toBe(false);
  });
});

describe("duplicateRuleKeys", () => {
  it("flags a rule repeating an earlier one at the same level only", () => {
    const keys = duplicateRuleKeys([
      { id: "a", field: "statusCode", operator: "equals", value: 200 },
      { id: "b", field: "statusCode", operator: "equals", value: 200, severity: "degraded" },
      { id: "c", field: "statusCode", operator: "equals", value: 201 },
      {
        kind: "group",
        id: "g",
        mode: "any",
        rules: [
          { id: "d", field: "statusCode", operator: "equals", value: 200 },
          { id: "e", field: "statusCode", operator: "equals", value: 200 },
          { id: "f", field: "body", jsonPath: "$.a[*]", match: "any", operator: "exists" },
          { id: "h", field: "body", jsonPath: "$.a[*]", match: "every", operator: "exists" },
        ],
      },
    ]);
    expect([...keys]).toEqual(["1", "3.1"]);
  });
});
