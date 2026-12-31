import { describe, expect, it } from "bun:test";
import type { AssertableFieldDto } from "@checkstack/common";
import { evaluateDraft, isEvaluable } from "./rule-verdict.logic";
import type { AssertionItemInput } from "./rule-tree.logic";

const assertable: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" },
  { field: "responseTimeMs", label: "Response time", symptom: "had an unexpected value", kind: "duration", unit: "ms" },
  { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" },
];
const values = { statusCode: 503, responseTimeMs: 120, body: JSON.stringify({ status: "down", items: [{ ok: true }, { ok: false }] }) };

describe("evaluateDraft", () => {
  it("maps pass / fail with the actual value and unit", () => {
    const { items, verdict } = evaluateDraft({
      items: [
        { id: "a", field: "statusCode", operator: "equals", value: 200 },
        { id: "b", field: "responseTimeMs", operator: "lessThan", value: 500, severity: "degraded" },
      ],
      assertable,
      values,
    });
    expect(items.get("0")).toMatchObject({ state: "fail", label: "Fails", detail: "got 503" });
    expect(items.get("1")).toMatchObject({ state: "pass", label: "Passes", detail: "got 120 ms" });
    expect(verdict).toBe("unhealthy");
  });

  it("reports skipped (optional + missing), not found and rule errors", () => {
    const { items } = evaluateDraft({
      items: [
        { id: "a", field: "body", jsonPath: "$.missing", operator: "equals", value: "x", optional: true },
        { id: "b", field: "body", jsonPath: "$.missing", operator: "equals", value: "x" },
        { id: "c", field: "body", jsonPath: "$.status", operator: "matches", value: "(a)\\1" },
      ],
      assertable,
      values,
    });
    expect(items.get("0")).toMatchObject({ state: "skipped", detail: "field not present" });
    expect(items.get("1")).toMatchObject({ state: "fail", detail: "not found" });
    expect(items.get("2")?.state).toBe("error");
    expect(items.get("2")?.label).toBe("Rule error");
  });

  it("gives groups and their members verdicts keyed by location", () => {
    const { items } = evaluateDraft({
      items: [
        {
          kind: "group",
          id: "g",
          mode: "any",
          rules: [
            { id: "m1", field: "statusCode", operator: "equals", value: 200 },
            { id: "m2", field: "body", jsonPath: "$.items[*].ok", match: "any", operator: "isTrue" },
          ],
        },
      ],
      assertable,
      values,
    });
    expect(items.get("0")?.state).toBe("pass");
    expect(items.get("0.0")?.state).toBe("fail");
    expect(items.get("0.1")?.state).toBe("pass");
    // A miss inside a passing Any of is not a problem.
    expect(items.get("0.0")).toMatchObject({ label: "Does not hold", neutral: true });
    expect(items.get("0.1")).toMatchObject({ label: "Passes" });
  });

  it("shows None of members neutrally: a match counts against, a miss is fine", () => {
    const { items } = evaluateDraft({
      items: [
        {
          kind: "group",
          id: "g",
          mode: "none",
          rules: [
            { id: "m1", field: "statusCode", operator: "equals", value: 500 },
            { id: "m2", field: "statusCode", operator: "equals", value: 503 },
            { id: "m3", field: "body", jsonPath: "$.nope", operator: "exists" },
          ],
        },
      ],
      assertable,
      values,
    });
    expect(items.get("0")?.state).toBe("fail");
    expect(items.get("0.0")).toMatchObject({ state: "fail", label: "Does not match", neutral: true });
    expect(items.get("0.1")).toMatchObject({ state: "pass", label: "Matches (counts against)", neutral: true });
  });

  it("leaves incomplete rules (and groups holding one) without a verdict", () => {
    const draft: AssertionItemInput[] = [
      { id: "a", field: "statusCode", operator: "lessThan" },
      { id: "b", field: "", operator: "exists" },
      { kind: "group", id: "g", mode: "all", rules: [{ id: "c", field: "statusCode", operator: "equals" }] },
      { id: "d", field: "statusCode", operator: "exists" },
    ];
    const { items } = evaluateDraft({ items: draft, assertable, values });
    expect([...items.keys()]).toEqual(["3"]);
    expect(isEvaluable({ rule: { id: "x", field: "statusCode", operator: "equals", value: "" }, assertable })).toBe(false);
  });

  it("evaluates legacy rules without ids", () => {
    const { items } = evaluateDraft({
      items: [{ field: "statusCode", operator: "equals", value: 503 }],
      assertable,
      values,
    });
    expect(items.get("0")?.state).toBe("pass");
  });
});
