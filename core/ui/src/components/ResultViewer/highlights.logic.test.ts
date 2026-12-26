import { describe, expect, it } from "bun:test";
import type { ResultEnvelope, ResultRuleOutcome } from "@checkstack/common";
import {
  defaultPickSentence,
  failingHighlights,
  highlightsFromRules,
  indexHighlights,
  orderRuleBlocks,
  groupItemErrors,
  outcomePresentation,
  outcomeSentence,
  pickLabel,
  ruleBlocksByItem,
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

describe("outcomeSentence", () => {
  const base = { ruleId: "r", field: "statusCode", label: "Status code", operator: "lessThan" as const, state: "fail" as const };

  it("never quotes numbers and names a path as a field with its quantifier", () => {
    expect(outcomeSentence({ ...base, value: 400 })).toBe("Status code is less than 400");
    expect(outcomeSentence({ ...base, value: "400" })).toBe("Status code is less than 400");
    expect(
      outcomeSentence({ ...base, field: "body", label: "Response body", jsonPath: "$.items[*].type", match: "any", operator: "equals", value: "all" }),
    ).toBe('Any value of field items[*].type in the response body is "all"');
  });
});

describe("outcomePresentation", () => {
  const rule = { ruleId: "r", field: "statusCode", label: "Status code", operator: "equals" as const, value: 500 };

  it("says what was seen in one sentence, without repeating the rule", () => {
    const shown = outcomePresentation({ rule: { ...rule, state: "fail", reason: "mismatch", actual: "200", actualType: "number", message: "Status code should be 500, but was 200" } });
    expect(shown).toEqual({ label: "Failed", state: "fail", flagged: true, detail: "Got 200." });
    // The type is said only when it is the reason.
    expect(outcomePresentation({ rule: { ...rule, state: "fail", reason: "wrongType", actual: "200", actualType: "string" } }).detail).toBe(
      "Got 200 (text), a different type than the rule compares.",
    );
    expect(outcomePresentation({ rule: { ...rule, state: "fail", reason: "notFound" } }).detail).toBe("Field not present in the result.");
  });

  it("shows a None of member neutrally: a match counts against, a miss is fine", () => {
    const group = { mode: "none" as const, state: "pass" as const };
    expect(outcomePresentation({ rule: { ...rule, state: "fail", reason: "mismatch", actual: "200", actualType: "number" }, group })).toEqual({
      label: "Did not match",
      state: "neutral",
      flagged: false,
    });
    expect(
      outcomePresentation({ rule: { ...rule, state: "pass", actual: "500", actualType: "number" }, group: { mode: "none", state: "fail" } }),
    ).toEqual({ label: "Matched (counts against)", state: "neutral", flagged: false, detail: "Got 500." });
    // A missing field still fails the group.
    expect(outcomePresentation({ rule: { ...rule, state: "fail", reason: "notFound" }, group }).flagged).toBe(true);
  });

  it("does not flag a miss inside a passing Any of group", () => {
    expect(
      outcomePresentation({ rule: { ...rule, state: "fail", reason: "mismatch" }, group: { mode: "any", state: "pass" } }),
    ).toMatchObject({ label: "Did not hold", flagged: false });
  });
});

describe("groupItemErrors (LATE-16)", () => {
  const refused = (id: string) => ({ itemId: id, itemLabel: `GET /${id}`, itemNoun: "requests", message: "connection refused" });

  it("says one reason once, for all items", () => {
    expect(groupItemErrors({ itemErrors: ["a", "b", "c"].map(refused), itemCount: 3 })).toEqual([
      { title: "All 3 requests failed", message: "connection refused", names: ["GET /a", "GET /b", "GET /c"] },
    ]);
  });

  it("does not say all when others ran, and keeps different reasons apart", () => {
    const groups = groupItemErrors({
      itemErrors: [refused("a"), refused("b"), { itemId: "s", itemLabel: "Shell script", message: "took too long" }],
      itemCount: 4,
    });
    expect(groups.map(({ title }) => title)).toEqual(["2 requests failed", "Shell script failed"]);
  });
});

describe("defaultPickSentence", () => {
  it("reads <label> <operator> <value>, with the unit for numbers", () => {
    expect(defaultPickSentence({ path: "$.statusCode", value: 503, label: "Status code" })).toBe("Status code is 503");
    expect(defaultPickSentence({ path: "$.data.status", value: "down" })).toBe('Field data.status is "down"');
  });

  it("bounds a measurement with headroom instead of pinning one reading", () => {
    expect(defaultPickSentence({ path: "$.t", value: 120, label: "Response time", unit: "ms" })).toBe(
      "Response time is less than 300 ms",
    );
    expect(suggestOperator(22, "ms")).toBe("lessThan");
    expect(suggestOperator(22)).toBe("equals");
    // An explicit equality from the host is kept.
    expect(defaultPickSentence({ path: "$.t", value: 120, label: "Response time", unit: "ms", suggestedOperator: "equals" })).toBe(
      "Response time is 120 ms",
    );
  });

  it("drops the value for value-less operators and honors the suggested operator", () => {
    expect(defaultPickSentence({ path: "$.ok", value: true })).toBe("Field ok is true");
    expect(defaultPickSentence({ path: "$.items", value: [1] })).toBe("Field items is not empty");
    expect(defaultPickSentence({ path: "$.n", value: 3, suggestedOperator: "greaterThan" })).toBe("Field n is greater than 3");
  });

  it("clips long values", () => {
    expect(defaultPickSentence({ path: "$.s", value: "x".repeat(200) }).length).toBeLessThan(80);
  });
});

describe("ruleBlocksByItem", () => {
  it("splits rules by check item, items with a failing rule first", () => {
    const blocks = orderRuleBlocks({
      rules: [
        rule({ ruleId: "a1", state: "pass", itemId: "a", itemLabel: "GET https://a/" }),
        rule({ ruleId: "b1", state: "fail", itemId: "b", itemLabel: "GET https://b/" }),
        rule({ ruleId: "a2", state: "pass", itemId: "a", itemLabel: "GET https://a/" }),
      ],
    });
    const items = ruleBlocksByItem(blocks);
    expect(items?.map((item) => [item.itemLabel, item.failing, item.blocks.length])).toEqual([
      ["GET https://b/", 1, 1],
      ["GET https://a/", 0, 2],
    ]);
    expect(items?.[0]?.firstRule.ruleId).toBe("b1");
  });

  it("needs no item headings for a single item", () => {
    const blocks = orderRuleBlocks({
      rules: [rule({ ruleId: "a1", itemId: "a" }), rule({ ruleId: "a2", itemId: "a" })],
    });
    expect(ruleBlocksByItem(blocks)).toBeUndefined();
  });
});
