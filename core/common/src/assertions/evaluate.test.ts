import { describe, expect, it } from "bun:test";
import {
  evaluateAssertionSet,
  evaluateRule,
  formatValue,
  type RuleOutcome,
} from "./evaluate";
import {
  NUMERIC_OPERATORS,
  normalizeAssertionSet,
  RULE_OPERATORS,
  type GroupMemberRule,
  type RuleOperator,
} from "./model";

const rule = (
  partial: Partial<GroupMemberRule> & Pick<GroupMemberRule, "field" | "operator">,
): GroupMemberRule => ({
  id: "r1",
  expectedType: "any",
  optional: false,
  ...partial,
});

const run = (
  partial: Partial<GroupMemberRule> & Pick<GroupMemberRule, "field" | "operator">,
  result: Record<string, unknown>,
): RuleOutcome => evaluateRule({ rule: rule(partial), result });

const NEGATIVE_OPERATORS: RuleOperator[] = [
  "notEquals",
  "notContains",
  "notMatches",
  "notIncludes",
  "isNotNull",
  "isNotEmpty",
  "isEmpty",
];

describe("F1: messages never show internal names", () => {
  it("names the JSONPath, not a synthetic field", () => {
    const outcome = run(
      { field: "body", jsonPath: "$.status", operator: "equals", value: "ok" },
      { body: JSON.stringify({ status: "degraded" }) },
    );
    expect(outcome.state).toBe("fail");
    expect(outcome.message).toBe('$.status should be "ok", but was "degraded"');
    expect(outcome.message).not.toContain("__");
  });

  it("uses the declared label and unit for plain fields", () => {
    const outcome = evaluateRule({
      rule: rule({ field: "responseTimeMs", operator: "lessThan", value: 500 }),
      result: { responseTimeMs: 812 },
      describeField: () => ({ label: "Response time", unit: "ms" }),
    });
    expect(outcome.message).toBe(
      "Response time should be less than 500 ms, but was 812 ms",
    );
  });
});

describe("F2: a missing path fails every operator (negatives too) unless optional", () => {
  const missing = { body: JSON.stringify({ other: 1 }) };
  for (const operator of RULE_OPERATORS) {
    if (operator === "notExists") continue;
    it(`${operator} on a missing path fails with "not found"`, () => {
      const outcome = run(
        { field: "body", jsonPath: "$.status", operator, value: "x" },
        missing,
      );
      expect(outcome.state).toBe("fail");
      expect(outcome.reason).toBe("notFound");
      expect(outcome.message).toBe("$.status not found");
    });
  }

  it("notExists passes on a missing path", () => {
    expect(
      run({ field: "body", jsonPath: "$.status", operator: "notExists" }, missing)
        .state,
    ).toBe("pass");
  });

  for (const operator of NEGATIVE_OPERATORS) {
    it(`optional ${operator} on a missing path is skipped, not passed`, () => {
      const outcome = run(
        { field: "body", jsonPath: "$.status", operator, value: "x", optional: true },
        missing,
      );
      expect(outcome.state).toBe("skipped");
      expect(outcome.message).toContain("not present");
    });
  }

  it("a missing plain field fails too", () => {
    const outcome = run({ field: "statusCode", operator: "notEquals", value: 500 }, {});
    expect(outcome.state).toBe("fail");
    expect(outcome.message).toBe("statusCode not found");
  });

  it("exists ignores optional (a missing field still fails exists)", () => {
    expect(
      run({ field: "x", operator: "exists", optional: true }, {}).state,
    ).toBe("fail");
  });
});

describe("F3: null is present, not missing", () => {
  const body = JSON.stringify({ error: null });
  it("exists passes on null", () => {
    expect(run({ field: "body", jsonPath: "$.error", operator: "exists" }, { body }).state).toBe("pass");
  });
  it("notExists fails on null", () => {
    expect(run({ field: "body", jsonPath: "$.error", operator: "notExists" }, { body }).state).toBe("fail");
  });
  it("isNull / isNotNull test null", () => {
    expect(run({ field: "body", jsonPath: "$.error", operator: "isNull" }, { body }).state).toBe("pass");
    expect(run({ field: "body", jsonPath: "$.error", operator: "isNotNull" }, { body }).state).toBe("fail");
  });
});

describe("F4: no silent numeric coercion", () => {
  const notNumbers: unknown[] = ["", null, true, [], {}, "abc", " "];
  for (const operator of NUMERIC_OPERATORS) {
    for (const value of notNumbers) {
      it(`${operator} fails on ${JSON.stringify(value)}`, () => {
        const outcome = run({ field: "v", operator, value: 5 }, { v: value });
        expect(outcome.state).toBe("fail");
        expect(outcome.reason).toBe("wrongType");
        expect(outcome.message).toContain("not a number");
      });
    }
  }

  it("accepts a numeric text in lenient (any) mode", () => {
    expect(run({ field: "v", operator: "lessThan", value: 5 }, { v: "4.5" }).state).toBe("pass");
  });

  it("rejects a numeric text when the type is number", () => {
    const outcome = run(
      { field: "v", operator: "lessThan", value: 5, expectedType: "number" },
      { v: "4.5" },
    );
    expect(outcome.state).toBe("fail");
    expect(outcome.reason).toBe("wrongType");
  });

  it("isEmpty does not treat 0 as empty", () => {
    expect(run({ field: "v", operator: "isEmpty" }, { v: 0 }).state).toBe("fail");
  });
});

describe("F5: multi-match paths need an explicit match mode", () => {
  const body = JSON.stringify({ items: [{ s: "up" }, { s: "up" }, { s: "down" }] });
  it("an indefinite path without a mode is a rule error", () => {
    const outcome = run({ field: "body", jsonPath: "$.items[*].s", operator: "equals", value: "up" }, { body });
    expect(outcome.state).toBe("error");
    expect(outcome.reason).toBe("ambiguousPath");
  });
  it("every reports the failing item", () => {
    const outcome = run(
      { field: "body", jsonPath: "$.items[*].s", operator: "equals", value: "up", match: "every" },
      { body },
    );
    expect(outcome.state).toBe("fail");
    expect(outcome.actualPath).toBe("$.items[2].s");
    expect(outcome.message).toContain("$.items[2].s");
  });
  it("any passes when one item holds", () => {
    expect(
      run({ field: "body", jsonPath: "$.items[*].s", operator: "equals", value: "down", match: "any" }, { body }).state,
    ).toBe("pass");
  });
  it("none reports the offending item", () => {
    const outcome = run(
      { field: "body", jsonPath: "$.items[*].s", operator: "equals", value: "down", match: "none" },
      { body },
    );
    expect(outcome.state).toBe("fail");
    expect(outcome.actualPath).toBe("$.items[2].s");
  });
  it("index picks one item", () => {
    expect(
      run({ field: "body", jsonPath: "$.items[*].s", operator: "equals", value: "down", match: "index", index: 2 }, { body }).state,
    ).toBe("pass");
  });
  it("every over zero items fails as not found", () => {
    const outcome = run(
      { field: "body", jsonPath: "$.items", operator: "equals", value: "up", match: "every" },
      { body: JSON.stringify({ items: [] }) },
    );
    expect(outcome.state).toBe("fail");
    expect(outcome.reason).toBe("notFound");
  });
  it("a match mode over a list field quantifies its items", () => {
    expect(
      run({ field: "tags", operator: "startsWith", value: "a", match: "every" }, { tags: ["ab", "ac"] }).state,
    ).toBe("pass");
  });
});

describe("F6: patterns are bounded and errors are reported", () => {
  it("an invalid pattern is a rule error, not a silent fail", () => {
    const outcome = run({ field: "v", operator: "matches", value: "(" }, { v: "x" });
    expect(outcome.state).toBe("error");
    expect(outcome.reason).toBe("invalidPattern");
  });
  it("a catastrophic pattern is refused before running", () => {
    const outcome = run({ field: "v", operator: "matches", value: "(a+)+$" }, { v: `${"a".repeat(40)}!` });
    expect(outcome.state).toBe("error");
  });
  it("matching runs on a bounded input", () => {
    const big = `${"a".repeat(200_000)}needle`;
    expect(run({ field: "v", operator: "matches", value: "needle" }, { v: big }).state).toBe("fail");
  });
});

describe("F7: the actual value keeps its type", () => {
  it("formats text quoted and numbers plain", () => {
    expect(formatValue({ value: "200" })).toBe('"200"');
    expect(formatValue({ value: 200 })).toBe("200");
  });
  it("a typed string rule explains a number mismatch", () => {
    const outcome = run({ field: "v", operator: "equals", value: "200", expectedType: "string" }, { v: 200 });
    expect(outcome.state).toBe("fail");
    expect(outcome.actualType).toBe("number");
    expect(outcome.message).toContain("not text");
  });
  it("lenient equals still matches 200 and \"200\"", () => {
    expect(run({ field: "v", operator: "equals", value: "200" }, { v: 200 }).state).toBe("pass");
  });
});

describe("rule errors are a third state", () => {
  it("a non-JSON source is an error with the configured severity", () => {
    const set = normalizeAssertionSet([
      { field: "body", jsonPath: "$.a", operator: "exists", severity: "degraded" },
    ]);
    const evaluation = evaluateAssertionSet({ set, result: { body: "<html>" } });
    expect(evaluation.rules[0]?.state).toBe("error");
    expect(evaluation.verdict).toBe("degraded");
  });
});

describe("groups and verdict", () => {
  const result = { statusCode: 204, body: JSON.stringify({ ok: true }) };
  it("Any of passes when one member holds", () => {
    const set = normalizeAssertionSet([
      {
        kind: "group",
        mode: "any",
        rules: [
          { field: "statusCode", operator: "equals", value: 200 },
          { field: "statusCode", operator: "equals", value: 204 },
        ],
      },
    ]);
    expect(evaluateAssertionSet({ set, result }).verdict).toBe("healthy");
  });
  it("None of fails when a member holds and names it", () => {
    const set = normalizeAssertionSet([
      {
        kind: "group",
        mode: "none",
        severity: "degraded",
        rules: [{ field: "statusCode", operator: "equals", value: 204 }],
      },
    ]);
    const evaluation = evaluateAssertionSet({ set, result });
    expect(evaluation.verdict).toBe("degraded");
    expect(evaluation.groups[0]?.state).toBe("fail");
    expect(evaluation.summary).toContain("statusCode");
  });
  it("None of fails when a required member's field is missing", () => {
    const set = normalizeAssertionSet([
      { kind: "group", mode: "none", rules: [{ field: "missing", operator: "equals", value: 1 }] },
    ]);
    expect(evaluateAssertionSet({ set, result }).verdict).toBe("unhealthy");
  });
  it("verdict is the worst failing severity and names the deciding items", () => {
    const set = normalizeAssertionSet([
      { id: "slow", field: "statusCode", operator: "equals", value: 200, severity: "degraded" },
      { id: "bad", field: "statusCode", operator: "lessThan", value: 100 },
    ]);
    const evaluation = evaluateAssertionSet({ set, result });
    expect(evaluation.verdict).toBe("unhealthy");
    expect(evaluation.decidedBy).toEqual(["bad"]);
  });
  it("degraded only when every failing item is degraded", () => {
    const set = normalizeAssertionSet([
      { id: "slow", field: "statusCode", operator: "equals", value: 200, severity: "degraded" },
    ]);
    const evaluation = evaluateAssertionSet({ set, result });
    expect(evaluation.verdict).toBe("degraded");
    expect(evaluation.decidedBy).toEqual(["slow"]);
  });
  it("an all-skipped group does not fail", () => {
    const set = normalizeAssertionSet([
      { kind: "group", mode: "all", rules: [{ field: "x", operator: "equals", value: 1, optional: true }] },
    ]);
    const evaluation = evaluateAssertionSet({ set, result });
    expect(evaluation.verdict).toBe("healthy");
    expect(evaluation.groups[0]?.state).toBe("skipped");
  });
});

describe("normalizeAssertionSet", () => {
  it("reads a legacy flat list as required, unhealthy rules with ids", () => {
    const set = normalizeAssertionSet([{ field: "statusCode", operator: "equals", value: 200 }]);
    expect(set[0]).toMatchObject({ optional: false, severity: "unhealthy", expectedType: "any" });
    expect(set[0]?.id).toMatch(/^r[0-9a-f]{8}$/);
  });
  it("derives the same id for the same manifest (GitOps)", () => {
    const input = [{ field: "a", operator: "exists" }];
    expect(normalizeAssertionSet(input)[0]?.id).toBe(normalizeAssertionSet(input)[0]?.id);
  });
  it("keeps ids unique", () => {
    const set = normalizeAssertionSet([
      { id: "x", field: "a", operator: "exists" },
      { id: "x", field: "b", operator: "exists" },
    ]);
    expect(new Set(set.map((item) => item.id)).size).toBe(2);
  });
});
