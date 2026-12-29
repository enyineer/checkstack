import { describe, expect, it } from "bun:test";
import type { AssertableFieldDto } from "@checkstack/common";
import {
  changeRuleField,
  changeRuleJsonPath,
  changeRuleMatch,
  changeRuleOperator,
  findField,
  operatorOptions,
  seedRule,
  showsMatchMode,
  takesJsonPath,
  valueFromInputText,
  valueInputKind,
  valueToInputText,
  withValue,
} from "./rule-fields.logic";
import type { RuleInput } from "./rule-tree.logic";

const status: AssertableFieldDto = { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" };
const latency: AssertableFieldDto = { field: "responseTimeMs", label: "Response time", symptom: "had an unexpected value", kind: "duration", unit: "ms" };
const body: AssertableFieldDto = { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" };
const tags: AssertableFieldDto = { field: "tags", label: "Tags", symptom: "had an unexpected value", kind: "list" };
const grpc: AssertableFieldDto = {
  field: "status",
  label: "Status", symptom: "had an unexpected value",
  kind: "enum",
  enumLabels: { SERVING: "Serving", NOT_SERVING: "Not serving" },
};
const ok: AssertableFieldDto = { field: "ok", label: "OK", symptom: "had an unexpected value", kind: "boolean" };
const assertable = [status, latency, body, tags, grpc, ok];

describe("operators and value inputs", () => {
  it("offers the field kind's operators, worded", () => {
    const options = operatorOptions({ field: status });
    expect(options[0]).toEqual({ value: "equals", label: "is" });
    expect(options.map((option) => option.value)).toContain("lessThan");
    expect(options.map((option) => option.value)).not.toContain("contains");
  });

  it("offers every operator when reading into JSON with a path, and keeps a stored operator", () => {
    expect(operatorOptions({ field: status, jsonPath: "$.a" }).map((option) => option.value)).toContain("contains");
    expect(operatorOptions({ field: status, current: "contains" }).at(-1)).toEqual({ value: "contains", label: "contains" });
  });

  it("picks the value input by operator and field kind", () => {
    expect(valueInputKind({ field: status, operator: "exists" })).toBe("none");
    expect(valueInputKind({ field: tags, operator: "lengthEquals" })).toBe("number");
    expect(valueInputKind({ field: body, operator: "matches" })).toBe("pattern");
    expect(valueInputKind({ field: latency, operator: "lessThan" })).toBe("number");
    expect(valueInputKind({ field: grpc, operator: "equals" })).toBe("enum");
    expect(valueInputKind({ field: { ...grpc, enumLabels: {} }, operator: "equals" })).toBe("text");
    expect(valueInputKind({ field: ok, operator: "equals" })).toBe("boolean");
    expect(valueInputKind({ field: body, operator: "equals", jsonPath: "$.n" })).toBe("text");
    expect(valueInputKind({ field: body, operator: "greaterThan", jsonPath: "$.n" })).toBe("number");
  });

  it("finds fields (also by the legacy `.$` suffix) and knows which take a JSONPath", () => {
    expect(findField({ assertable, field: "body.$" })).toBe(body);
    expect(takesJsonPath(body)).toBe(true);
    expect(takesJsonPath(tags)).toBe(true);
    expect(takesJsonPath(status)).toBe(false);
  });
});

describe("match mode visibility", () => {
  it("shows only for paths that can match many values, list fields, or a stored mode", () => {
    expect(showsMatchMode({ field: body, rule: { jsonPath: "$.status" } })).toBe(false);
    expect(showsMatchMode({ field: body, rule: { jsonPath: "$.items[*].status" } })).toBe(true);
    expect(showsMatchMode({ field: body, rule: { jsonPath: "$..id" } })).toBe(true);
    expect(showsMatchMode({ field: body, rule: { jsonPath: "$.items[?(@.up)]" } })).toBe(true);
    expect(showsMatchMode({ field: tags, rule: {} })).toBe(true);
    expect(showsMatchMode({ field: status, rule: {} })).toBe(false);
    expect(showsMatchMode({ field: status, rule: { match: "any" } })).toBe(true);
  });
});

describe("rule changes", () => {
  const rule: RuleInput = { id: "r", field: "body", jsonPath: "$.a[*]", match: "any", operator: "contains", value: "x", severity: "degraded" };

  it("seeds a rule on the first (or a named) field", () => {
    expect(seedRule({ assertable, id: "rule-1" })).toEqual({ id: "rule-1", field: "statusCode", operator: "equals" });
    expect(seedRule({ assertable, id: "r", field: "ok" })).toEqual({ id: "r", field: "ok", operator: "isTrue" });
    expect(seedRule({ assertable: [], id: "r" })).toBeUndefined();
  });

  it("resets path, value and match on a field change, keeping a fitting operator and the severity", () => {
    expect(changeRuleField({ rule, field: status })).toEqual({ id: "r", field: "statusCode", operator: "equals", severity: "degraded" });
    expect(changeRuleField({ rule: { ...rule, operator: "equals" }, field: grpc }).operator).toBe("equals");
  });

  it("drops the value for a value-less operator", () => {
    expect(changeRuleOperator({ rule, operator: "exists" })).not.toHaveProperty("value");
    expect(changeRuleOperator({ rule, operator: "equals" }).value).toBe("x");
    // Choosing a comparison corrects a stored rule the server could not read.
    const broken = { ...rule, unreadable: '"eq" is not a comparison' };
    expect(changeRuleOperator({ rule: broken, operator: "equals" })).not.toHaveProperty("unreadable");
  });

  it("keeps the mark of a cut rule until its cut text was entered again", () => {
    const cut: RuleInput = { id: "r", field: "body", operator: "equals", value: "x".repeat(2000), unreadable: "too long" };
    expect(changeRuleJsonPath({ rule: cut, jsonPath: "$.a", field: body })).toHaveProperty("unreadable");
    expect(changeRuleOperator({ rule: cut, operator: "contains" })).toHaveProperty("unreadable");
    expect(withValue({ rule: cut, value: "short" })).not.toHaveProperty("unreadable");
  });

  it("defaults the match mode for a many-valued path and drops it when the path no longer is", () => {
    const base: RuleInput = { id: "r", field: "body", operator: "equals", value: "up" };
    const many = changeRuleJsonPath({ rule: base, jsonPath: "$.items[*].status", field: body });
    expect(many.match).toBe("every");
    const kept = changeRuleJsonPath({ rule: { ...many, match: "none" }, jsonPath: "$..status", field: body });
    expect(kept.match).toBe("none");
    const single = changeRuleJsonPath({ rule: { ...many, match: "index", index: 2 }, jsonPath: "$.status", field: body });
    expect(single).not.toHaveProperty("match");
    expect(single).not.toHaveProperty("index");
    const list = changeRuleJsonPath({ rule: { id: "r", field: "tags", operator: "includes", match: "any" }, jsonPath: "", field: tags });
    expect(list.match).toBe("any");
    expect(list).not.toHaveProperty("jsonPath");
  });

  it("seeds the index for match: index and clears it for other modes", () => {
    expect(changeRuleMatch({ rule, match: "index" })).toMatchObject({ match: "index", index: 0 });
    expect(changeRuleMatch({ rule: { ...rule, match: "index", index: 3 }, match: "every" })).not.toHaveProperty("index");
    expect(changeRuleMatch({ rule, match: undefined })).not.toHaveProperty("match");
  });
});

describe("value text", () => {
  it("round-trips input text by kind, keeping unparsable numbers as text for the format error", () => {
    expect(valueFromInputText({ text: "", kind: "number" })).toBeUndefined();
    expect(valueFromInputText({ text: "500", kind: "number" })).toBe(500);
    expect(valueFromInputText({ text: "5O0", kind: "number" })).toBe("5O0");
    expect(valueFromInputText({ text: "true", kind: "boolean" })).toBe(true);
    expect(valueFromInputText({ text: "200", kind: "text" })).toBe("200");
    expect(valueToInputText(null)).toBe("");
    expect(valueToInputText(42)).toBe("42");
    const rule: RuleInput = { id: "r", field: "statusCode", operator: "equals", value: 1 };
    expect(withValue({ rule, value: undefined })).not.toHaveProperty("value");
    expect(withValue({ rule, value: 3 }).value).toBe(3);
  });
});
