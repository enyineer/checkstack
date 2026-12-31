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
  readAssertionSet,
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
  it.each([
    ["(a+)+$", `${"a".repeat(60_000)}!`],
    ["error.*code.*id.*timeout", "error code id ".repeat(4500)],
    [".*error.*status.*failed", '{"id":1,"status":"ok","error":null},'.repeat(1800)],
    ["\\s*\\s*\\s*x", " ".repeat(60_000)],
    [`${"a?".repeat(34)}b`, "a".repeat(60_000)],
  ])("decides %s on a hostile text at once", (value, text) => {
    const started = performance.now();
    expect(run({ field: "v", operator: "matches", value }, { v: text }).state).toBe("fail");
    expect(run({ field: "v", operator: "matches", value, legacyComparison: true }, { v: text }).state).toBe("fail");
    expect(performance.now() - started).toBeLessThan(3000);
  });
  it("reports a rule it cannot decide instead of guessing", () => {
    const v = "a".repeat(5000);
    const started = performance.now();
    for (const [value, legacyComparison] of [
      ["(.{0,400}){9}q", undefined],
      ["(.{0,400}){9}q", true],
      ["(a+)+\\1b", true],
    ] as const) {
      const outcome = run({ field: "v", operator: "notMatches", value, legacyComparison }, { v });
      const matches = run({ field: "v", operator: "matches", value, legacyComparison }, { v });
      if (!legacyComparison) expect(outcome.state).toBe("error");
      expect(matches.state).toBe("error");
      expect(matches.reason).toBe("invalidPattern");
      expect(matches.message).toContain("too much work");
    }
    expect(performance.now() - started).toBeLessThan(8000);
  });
  it("limits what all patterns of one set cost together", () => {
    const set = normalizeAssertionSet(
      Array.from({ length: 100 }, (_, index) => ({
        field: "v",
        operator: "notMatches",
        value: `(.{0,400}){9}q${index}`,
      })),
    );
    const started = performance.now();
    const evaluation = evaluateAssertionSet({ set, result: { v: "a".repeat(60_000) } });
    expect(evaluation.verdict).toBe("unhealthy");
    expect(performance.now() - started).toBeLessThan(8000);
  });
  it("matching runs on a bounded input", () => {
    const big = `${"a".repeat(200_000)}needle`;
    expect(run({ field: "v", operator: "matches", value: "needle" }, { v: big }).state).toBe("fail");
  });
});

describe("JSONPath work is bounded", () => {
  const nested = (depth: number): unknown =>
    Array.from({ length: depth }).reduce<unknown>((inner) => ({ a: inner }), 1);

  it.each([
    ["$..*..*..*", 90],
    ["$..*..*..*..*..missing", 200],
    [`$${"[*,*]".repeat(60)}`, 80],
  ])("%s is a rule error, not a stall", (jsonPath, depth) => {
    const started = performance.now();
    for (const legacyComparison of [undefined, true]) {
      const outcome = run(
        { field: "v", jsonPath, operator: "exists", match: "any", legacyComparison },
        { v: nested(depth) },
      );
      expect(outcome.state).toBe("error");
      expect(outcome.message).toContain("reads too many values");
    }
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it("still answers ordinary recursive paths on a large document", () => {
    const items = Array.from({ length: 5000 }, (_, id) => ({ id, meta: { region: "eu" } }));
    const rule = { field: "v", jsonPath: "$..meta..region", operator: "equals", value: "eu", match: "every" } as const;
    expect(run(rule, { v: { items } }).state).toBe("pass");
  });
});

describe("a stored rule the server cannot read", () => {
  it("reports an error, so the check does not pass without it", () => {
    const set = readAssertionSet([{ field: "v", operator: "eq", value: 1 }]);
    const evaluation = evaluateAssertionSet({ set, result: { v: 1 } });
    expect(evaluation.verdict).toBe("unhealthy");
    expect(evaluation.summary).toContain('"eq" is not a comparison');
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

describe("settledStates", () => {
  const item = {
    id: "hidden",
    field: "token",
    operator: "equals" as const,
    value: "abc",
    expectedType: "string" as const,
    severity: "unhealthy" as const,
    optional: false,
  };
  const grade = (state: "pass" | "fail" | "skipped" | "error" | undefined, token: string) =>
    evaluateAssertionSet({
      set: normalizeAssertionSet([item]),
      result: { token },
      ...(state === undefined ? {} : { settledStates: { hidden: state, other: "fail" as const } }),
    });

  it("decides the rule whose shown value is masked", () => {
    expect(grade(undefined, "••••••").verdict).toBe("unhealthy");
    const passed = grade("pass", "••••••");
    expect(passed.verdict).toBe("healthy");
    expect(passed.rules[0]).not.toHaveProperty("message");
    for (const state of ["fail", "error"] as const) {
      const outcome = grade(state, "abc");
      expect(outcome.verdict).toBe("unhealthy");
      expect(outcome.rules[0]).toMatchObject({ state });
      expect(outcome.rules[0]?.message).toContain("value is hidden");
    }
    expect(grade("skipped", "••••••").verdict).toBe("healthy");
  });
});
