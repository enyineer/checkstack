import { describe, expect, it } from "bun:test";
import type { CollectorDto } from "@checkstack/healthcheck-common";
import type { AssertableFieldDto } from "@checkstack/common";
import {
  CHANGING_NUMBER_CAVEAT,
  describePickedRule,
  pickedRuleCaveat,
  draftViewerKinds,
  ruleFromPick,
  splitPickPath,
  suggestRuleForValue,
} from "./test-now.logic";

describe("draftViewerKinds", () => {
  it("maps entries whose collector names a viewer", () => {
    const collectors = [
      { id: "tls.cert", result: { assertable: [], defaults: [], viewer: "healthcheck.tlsCertificateChain" } },
      { id: "http.request", result: { assertable: [], defaults: [] } },
    ] as unknown as CollectorDto[];
    const kinds = draftViewerKinds({
      entries: [
        { id: "e1", collectorId: "tls.cert" },
        { id: "e2", collectorId: "http.request" },
      ],
      collectors,
    });
    expect([...kinds]).toEqual([["e1", "healthcheck.tlsCertificateChain"]]);
  });
});

describe("ruleFromPick", () => {
  const entryIds = ["e1"];

  it("turns a result-field pick into an equals rule on that entry", () => {
    expect(
      ruleFromPick({ pick: { sectionId: "e1", path: "$.statusCode", value: 503 }, entryIds, ruleId: "rule-1" }),
    ).toEqual({
      entryId: "e1",
      rule: { id: "rule-1", field: "statusCode", operator: "equals", value: 503, expectedType: "number", severity: "unhealthy" },
    });
  });

  it("turns a body pick into a JSONPath rule on the captured field", () => {
    expect(
      ruleFromPick({
        pick: { sectionId: "e1:body", path: "$.data.status", value: "ok" },
        entryIds,
        ruleId: "rule-2",
      }),
    ).toEqual({
      entryId: "e1",
      rule: {
        id: "rule-2",
        field: "body",
        jsonPath: "$.data.status",
        operator: "equals",
        value: "ok",
        expectedType: "string",
        severity: "unhealthy",
      },
    });
  });

  it("keeps a value-less suggestion without a value, and ignores foreign sections", () => {
    expect(
      ruleFromPick({
        pick: { sectionId: "e1", path: "$.ok", value: true, suggestedOperator: "isTrue" },
        entryIds,
        ruleId: "r",
      })?.rule,
    ).toEqual({ id: "r", field: "ok", operator: "isTrue", severity: "unhealthy" });
    expect(ruleFromPick({ pick: { sectionId: "other", path: "$.x", value: 1 }, entryIds, ruleId: "r" })).toBeUndefined();
    expect(ruleFromPick({ pick: { sectionId: "e1", path: "$", value: {} }, entryIds, ruleId: "r" })).toBeUndefined();
  });
});

describe("ruleFromPick ids and operators", () => {
  const entryIds = ["e1", "e10"];
  const assertable: AssertableFieldDto[] = [
    { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" },
    { field: "tags", label: "Tags", symptom: "had an unexpected value", kind: "list" },
    { field: "ok", label: "OK", symptom: "had an unexpected value", kind: "boolean" },
  ];

  it("gives the rule an id unique within the TARGET entry (not a prefix-matched one)", () => {
    const items: Record<string, Array<{ id: string; field: string; operator: "exists" }>> = {
      e1: [{ id: "rule-1", field: "statusCode", operator: "exists" }],
      e10: [
        { id: "rule-1", field: "statusCode", operator: "exists" },
        { id: "rule-2", field: "statusCode", operator: "exists" },
      ],
    };
    const made = ruleFromPick({
      pick: { sectionId: "e10", path: "$.statusCode", value: 200 },
      entryIds,
      itemsOf: (entryId) => items[entryId] ?? [],
    });
    expect(made?.entryId).toBe("e10");
    expect(made?.rule.id).toBe("rule-3");
  });

  it("suits the operator and compare-as type to the picked value", () => {
    expect(suggestRuleForValue({ value: 503 })).toEqual({ operator: "equals", expectedType: "number", value: 503 });
    expect(suggestRuleForValue({ value: "200" })).toEqual({ operator: "equals", value: "200" });
    expect(suggestRuleForValue({ value: "up" })).toEqual({ operator: "equals", expectedType: "string", value: "up" });
    expect(suggestRuleForValue({ value: "x".repeat(500) })).toEqual({ operator: "isNotEmpty" });
    expect(suggestRuleForValue({ value: false })).toEqual({ operator: "isFalse" });
    expect(suggestRuleForValue({ value: null })).toEqual({ operator: "isNull" });
    expect(suggestRuleForValue({ value: [] })).toEqual({ operator: "isEmpty" });
    expect(suggestRuleForValue({ value: { a: 1 } })).toEqual({ operator: "exists" });
  });

  it("bounds a measurement with headroom instead of pinning one reading", () => {
    expect(suggestRuleForValue({ value: 22, field: { kind: "duration", unit: "ms" } })).toEqual({
      operator: "lessThan",
      expectedType: "number",
      value: 60,
    });
    expect(suggestRuleForValue({ value: 2048, field: { kind: "number", unit: "rows" } })).toEqual({
      operator: "lessThan",
      expectedType: "number",
      value: 6000,
    });
    // A code (no unit) stays an equality.
    expect(suggestRuleForValue({ value: 503, field: { kind: "number" } })).toEqual({
      operator: "equals",
      expectedType: "number",
      value: 503,
    });
    const timed: AssertableFieldDto[] = [{ field: "executionTimeMs", label: "Execution time", symptom: "had an unexpected value", kind: "duration", unit: "ms" }];
    const pick = { sectionId: "e1", path: "$.executionTimeMs", value: 22 };
    expect(ruleFromPick({ pick, entryIds, ruleId: "rule-1", assertableOf: () => timed })?.rule).toEqual({
      id: "rule-1",
      field: "executionTimeMs",
      operator: "lessThan",
      value: 60,
      expectedType: "number",
      severity: "unhealthy",
    });
    expect(describePickedRule({ pick, entryIds, assertableOf: () => timed })).toBe("Execution time is less than 60 ms");
  });

  it("names a body path as a field, not raw JSONPath", () => {
    const body: AssertableFieldDto[] = [{ field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" }];
    expect(
      describePickedRule({
        pick: { sectionId: "e1:body", path: "$.completed", value: false },
        entryIds,
        assertableOf: () => body,
      }),
    ).toBe("Field completed in the response body is false");
  });

  it("falls back to an operator the declared field kind offers", () => {
    // A whole list field: isNotEmpty fits a list.
    expect(
      ruleFromPick({ pick: { sectionId: "e1", path: "$.tags", value: ["a"] }, entryIds, assertableOf: () => assertable })?.rule
        .operator,
    ).toBe("isNotEmpty");
    // null on a number field: isNull is offered for every kind.
    expect(
      ruleFromPick({ pick: { sectionId: "e1", path: "$.statusCode", value: null }, entryIds, assertableOf: () => assertable })
        ?.rule.operator,
    ).toBe("isNull");
    // Text on a list field: "equals" does not fit, so the kind's first operator is used (no value).
    const list = ruleFromPick({
      pick: { sectionId: "e1", path: "$.tags", value: "a" },
      entryIds,
      assertableOf: () => assertable,
    })?.rule;
    expect(list?.operator).toBe("includes");
    expect(list).not.toHaveProperty("value");
    // Presence operators fit every kind, so an object pick keeps "exists".
    expect(
      ruleFromPick({ pick: { sectionId: "e1", path: "$.ok", value: { x: 1 } }, entryIds, assertableOf: () => assertable })?.rule
        .operator,
    ).toBe("exists");
  });

  it("splits dotted and bracketed pick paths", () => {
    expect(splitPickPath("$.data.items[0]")).toEqual({ head: "data", rest: "$.items[0]" });
    expect(splitPickPath('$["odd key"].x')).toEqual({ head: "odd key", rest: "$.x" });
    expect(splitPickPath("$['a b']")).toEqual({ head: "a b" });
    expect(splitPickPath("$")).toBeUndefined();
  });

  it("describes the rule a pick would add, for the pick popover", () => {
    expect(
      describePickedRule({
        pick: { sectionId: "e1", path: "$.statusCode", value: 503 },
        entryIds,
        assertableOf: () => assertable,
      }),
    ).toBe("Status code is 503");
    expect(
      describePickedRule({ pick: { sectionId: "nope", path: "$.x", value: 1 }, entryIds, assertableOf: () => assertable }),
    ).toBeUndefined();
  });
});

// Regression (final UX critique M15): Shift+click on a changing counter added
// an equality rule that fails on the next run, with no hint.
describe("pickedRuleCaveat", () => {
  it("warns on an equality with a number read from a body", () => {
    const body: AssertableFieldDto[] = [{ field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" }];
    const sentence = describePickedRule({
      pick: { sectionId: "e1:body", path: "$.uptime", value: 123456 },
      entryIds: ["e1"],
      assertableOf: () => body,
    });
    expect(sentence).toContain(CHANGING_NUMBER_CAVEAT);
    expect(pickedRuleCaveat({ rule: { jsonPath: "$.count", operator: "equals", value: "42" } })).toBe(CHANGING_NUMBER_CAVEAT);
  });

  it("leaves exact fields, text and non-equality rules alone", () => {
    expect(pickedRuleCaveat({ rule: { operator: "equals", value: 200 } })).toBeUndefined();
    expect(pickedRuleCaveat({ rule: { jsonPath: "$.status", operator: "equals", value: "ok" } })).toBeUndefined();
    expect(pickedRuleCaveat({ rule: { jsonPath: "$.uptime", operator: "greaterThan", value: 0 } })).toBeUndefined();
  });
});
