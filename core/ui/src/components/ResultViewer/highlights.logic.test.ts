import { describe, expect, it } from "bun:test";
import type { ResultEnvelope, ResultRuleOutcome } from "@checkstack/common";
import {
  defaultPickSentence,
  failingHighlights,
  highlightsFromRules,
  indexHighlights,
  orderRuleBlocks,
  pickLabel,
  ruleCounts,
  ruleDomId,
  suggestOperator,
  verdictAnnouncement,
  verdictSentence,
} from "./highlights.logic";

const rule = (overrides: Partial<ResultRuleOutcome>): ResultRuleOutcome => ({
  ruleId: "r",
  field: "body",
  operator: "equals",
  state: "pass",
  ...overrides,
});

describe("highlightsFromRules", () => {
  it("maps located rules to highlights and drops skipped / unlocated ones", () => {
    const highlights = highlightsFromRules([
      rule({ ruleId: "a", state: "fail", location: { sectionId: "body", path: "$.status" }, message: "bad" }),
      rule({ ruleId: "b", state: "pass", location: { sectionId: "body", path: "$.ok" } }),
      rule({ ruleId: "c", state: "skipped", location: { sectionId: "body", path: "$.x" } }),
      rule({ ruleId: "d", state: "error" }),
    ]);
    expect(highlights).toEqual([
      { sectionId: "body", path: "$.status", verdict: "fail", ruleId: "a", message: "bad" },
      { sectionId: "body", path: "$.ok", verdict: "pass", ruleId: "b" },
    ]);
    expect(failingHighlights(highlights).map((h) => h.ruleId)).toEqual(["a"]);
  });

  it("indexes by section and path with the worst verdict winning", () => {
    const index = indexHighlights([
      { sectionId: "s", path: "$.a", verdict: "pass", ruleId: "1" },
      { sectionId: "s", path: "$.a", verdict: "fail", ruleId: "2" },
      { sectionId: "s", path: "$.a", verdict: "error", ruleId: "3" },
    ]);
    expect(index.get("s")?.get("$.a")?.ruleId).toBe("2");
  });
});

describe("orderRuleBlocks", () => {
  it("puts failing and error rules first and keeps groups together", () => {
    const rules = [
      rule({ ruleId: "p1", state: "pass" }),
      rule({ ruleId: "g1", groupId: "G", state: "pass" }),
      rule({ ruleId: "g2", groupId: "G", state: "fail" }),
      rule({ ruleId: "f1", state: "fail" }),
      rule({ ruleId: "s1", state: "skipped" }),
      rule({ ruleId: "e1", state: "error" }),
    ];
    const blocks = orderRuleBlocks({
      rules,
      groups: [{ groupId: "G", mode: "any", severity: "unhealthy", state: "fail" }],
    });
    expect(
      blocks.map((block) => (block.kind === "rule" ? block.rule.ruleId : `group:${block.group.groupId}`)),
    ).toEqual(["group:G", "f1", "e1", "p1", "s1"]);
    const group = blocks[0]!;
    expect(group.kind === "group" && group.rules.map((r) => r.ruleId)).toEqual(["g2", "g1"]);
  });

  it("shows members of an unknown group as lone rules", () => {
    const blocks = orderRuleBlocks({ rules: [rule({ ruleId: "x", groupId: "missing", state: "fail" })] });
    expect(blocks).toMatchObject([{ kind: "rule", rule: { ruleId: "x" } }]);
  });
});

describe("ruleCounts", () => {
  it("counts by state", () => {
    expect(
      ruleCounts({ rules: [rule({ state: "fail" }), rule({ state: "fail" }), rule({ state: "pass" })] }),
    ).toEqual({
      pass: 1,
      fail: 2,
      error: 0,
      skipped: 0,
    });
    expect(ruleCounts({ rules: undefined }).pass).toBe(0);
  });

  it("counts a group once by its own outcome, not its members", () => {
    // A None-of member whose rule does not hold is what the group wants: the
    // run passes, so the header must not say "1 failing".
    const counts = ruleCounts({
      rules: [
        rule({ ruleId: "top", state: "pass" }),
        rule({ ruleId: "n1", groupId: "none", state: "fail" }),
        rule({ ruleId: "a1", groupId: "any", state: "fail" }),
        rule({ ruleId: "a2", groupId: "any", state: "pass" }),
      ],
      groups: [
        { groupId: "none", mode: "none", severity: "unhealthy", state: "pass" },
        { groupId: "any", mode: "any", severity: "unhealthy", state: "pass" },
      ],
    });
    expect(counts).toEqual({ pass: 3, fail: 0, error: 0, skipped: 0 });
  });
});

describe("pick helpers", () => {
  it("suggests an operator from the value type", () => {
    expect(suggestOperator("ok")).toBe("equals");
    expect(suggestOperator(3)).toBe("equals");
    expect(suggestOperator(true)).toBe("isTrue");
    expect(suggestOperator(false)).toBe("isFalse");
    expect(suggestOperator(null)).toBe("isNull");
    expect(suggestOperator([])).toBe("isEmpty");
    expect(suggestOperator({})).toBe("exists");
  });

  it("names the pick button with path, value and type", () => {
    expect(pickLabel({ path: "$.data.status", value: "ok" })).toBe('Add rule for $.data.status, value "ok", text');
    expect(pickLabel({ path: "$.n", value: 5 })).toBe("Add rule for $.n, value 5, number");
  });

  it("builds a DOM-safe rule id", () => {
    expect(ruleDomId({ viewerId: "rv1", ruleId: "a.b/c" })).toBe("rv1-rule-a_b_c");
  });
});

describe("verdictSentence", () => {
  const base: Pick<ResultEnvelope, "verdict" | "summary"> = { verdict: "passed", summary: "OK" };
  it("says passed with the duration", () => {
    expect(verdictSentence({ result: { ...base, durationMs: 312 } })).toBe("Test passed in 312 ms");
  });

  it("names the failed stage and raw error", () => {
    expect(
      verdictSentence({
        result: {
          verdict: "transportFailure",
          summary: "Connection refused",
          stage: {
            steps: [
              { id: "dns", label: "DNS", status: "ok" },
              { id: "connect", label: "Connect", status: "failed" },
            ],
            rawError: "ECONNREFUSED 127.0.0.1:5432",
          },
        },
      }),
    ).toBe("Test failed at Connect: ECONNREFUSED 127.0.0.1:5432");
  });

  it("falls back to the summary", () => {
    expect(verdictSentence({ result: { verdict: "failed", summary: "status was 500" }, subject: "Check" })).toBe(
      "Check failed: status was 500",
    );
  });

  it("announces verdict and failing rule count", () => {
    expect(
      verdictAnnouncement({
        verdict: "failed",
        summary: "",
        sections: [],
        rules: [rule({ state: "fail" }), rule({ state: "pass" })],
      }),
    ).toBe("Result: failed, 1 rule failing");
  });
});

describe("defaultPickSentence", () => {
  it("reads <label> <operator> <value>, with the unit for numbers", () => {
    expect(defaultPickSentence({ path: "$.statusCode", value: 503, label: "Status code" })).toBe("Status code is 503");
    expect(defaultPickSentence({ path: "$.t", value: 120, label: "Response time", unit: "ms" })).toBe("Response time is 120 ms");
    expect(defaultPickSentence({ path: "$.data.status", value: "down" })).toBe('$.data.status is "down"');
  });

  it("drops the value for value-less operators and honours the suggested operator", () => {
    expect(defaultPickSentence({ path: "$.ok", value: true })).toBe("$.ok is true");
    expect(defaultPickSentence({ path: "$.items", value: [1] })).toBe("$.items is not empty");
    expect(defaultPickSentence({ path: "$.n", value: 3, suggestedOperator: "greaterThan" })).toBe("$.n is greater than 3");
  });

  it("clips long values", () => {
    expect(defaultPickSentence({ path: "$.s", value: "x".repeat(200) }).length).toBeLessThan(80);
  });
});
