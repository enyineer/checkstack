import { describe, expect, it } from "bun:test";
import type { AssertableFieldDto, ResultEnvelope } from "@checkstack/common";
import { evaluateDraft } from "../rules/rule-verdict.logic";
import type { AssertionItemInput } from "../rules/rule-tree.logic";
import { describeLastTest, liveTestOutcome } from "./live-test.logic";

const assertable: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" },
  { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" },
];

/** The server graded the sample with the rules as they were: one passing rule. */
const result: ResultEnvelope = {
  verdict: "passed",
  summary: "All rules passed",
  sections: [
    { kind: "value", id: "e1", label: "Request", value: { statusCode: 200 } },
    { kind: "body", id: "e1:body", label: "Response body", text: '{"ok":true}', byteLength: 11 },
  ],
  rules: [{ ruleId: "old", field: "statusCode", operator: "lessThan", value: 400, state: "pass", itemId: "e1" }],
};

const noneOf200: AssertionItemInput[] = [
  { kind: "group", id: "g", mode: "none", rules: [{ id: "m1", field: "statusCode", operator: "equals", value: 200 }] },
];

describe("liveTestOutcome", () => {
  it("grades the sample with the CURRENT rules, agreeing with the rule editor", () => {
    const outcome = liveTestOutcome({
      result,
      items: [{ entryId: "e1", label: "Request", assertions: noneOf200, assertable }],
    });
    // The rule editor's live chips use the same evaluator on the same values.
    const editor = evaluateDraft({ items: noneOf200, assertable, values: { statusCode: 200, body: '{"ok":true}' } });
    expect(editor.items.get("0")?.state).toBe("fail");
    expect(outcome.envelope.verdict).toBe("failed");
    expect(outcome.envelope.groups?.[0]).toMatchObject({ groupId: "g", state: "fail", itemId: "e1" });
    expect(outcome.envelope.rules?.map((rule) => rule.ruleId)).toEqual(["m1"]);
    expect(outcome.envelope.decidedBy).toEqual(["g"]);
    expect(outcome.serverOutcome).toBe("Check completed");
    // The sample itself is kept.
    expect(outcome.envelope.sections).toBe(result.sections);
  });

  it("points rules at the value they read, the captured body for a JSONPath", () => {
    const outcome = liveTestOutcome({
      result,
      items: [
        {
          entryId: "e1",
          label: "Request",
          assertions: [
            { id: "a", field: "statusCode", operator: "lessThan", value: 400, severity: "degraded" },
            { id: "b", field: "body", jsonPath: "$.ok", operator: "isTrue" },
          ],
          assertable,
        },
      ],
    });
    expect(outcome.envelope.verdict).toBe("passed");
    expect(outcome.envelope.rules?.[0]).toMatchObject({
      location: { sectionId: "e1", path: "$.statusCode" },
      label: "Status code",
      severity: "degraded",
      itemLabel: "Request",
    });
    expect(outcome.envelope.rules?.[1]?.location?.sectionId).toBe("e1:body");
    expect(outcome.passing).toBe(2);
    expect(describeLastTest({ outcome, stale: false })).toBe("Last test: every rule passes on its sample.");
  });

  it("leaves incomplete rules out (no verdict yet)", () => {
    const outcome = liveTestOutcome({
      result,
      items: [{ entryId: "e1", label: "Request", assertions: [{ id: "a", field: "statusCode", operator: "equals", value: "" }], assertable }],
    });
    expect(outcome.envelope.rules).toBeUndefined();
    expect(outcome.envelope.verdict).toBe("passed");
    expect(describeLastTest({ outcome, stale: true })).toBe(
      "Last test: the check completed. You changed the check since then.",
    );
  });

  it("keeps a transport failure as is: rules do not apply", () => {
    const failed: ResultEnvelope = { verdict: "transportFailure", summary: "Connection refused", sections: [] };
    const outcome = liveTestOutcome({ result: failed, items: [] });
    expect(outcome.envelope).toBe(failed);
    expect(outcome.ran).toBe(false);
    expect(outcome.serverOutcome).toBe("Could not run: Connection refused");
    expect(describeLastTest({ outcome, stale: false })).toBe("Last test: the check could not run.");
  });

  it("counts failing rules for the footer", () => {
    const outcome = liveTestOutcome({
      result,
      items: [{ entryId: "e1", label: "Request", assertions: noneOf200, assertable }],
    });
    expect(describeLastTest({ outcome, stale: false })).toBe("Last test: 1 rule fails on its sample.");
  });

  // Regression (final UX critique H1): a script that returned `success: false`
  // (or did not compile) showed "Passed / No rules yet" in the test panel.
  describe("a check item that could not complete", () => {
    const scriptResult = ({ message }: { message: string }): ResultEnvelope => ({
      verdict: "failed",
      summary: `Check failed: ${message}`,
      sections: [{ kind: "value", id: "s1", label: "TypeScript script", value: { success: false, message } }],
      itemErrors: [{ itemId: "s1", itemLabel: "TypeScript script", message }],
    });

    it("fails on the script's own verdict, with its message as the why", () => {
      const outcome = liveTestOutcome({
        result: scriptResult({ message: "queue depth 42" }),
        items: [{ entryId: "s1", label: "TypeScript script", assertions: [], assertable: [] }],
      });
      expect(outcome.envelope.verdict).toBe("failed");
      expect(outcome.envelope.summary).toBe("queue depth 42");
      expect(outcome.ran).toBe(true);
      expect(outcome.serverOutcome).toBe("TypeScript script failed: queue depth 42");
      expect(describeLastTest({ outcome, stale: false })).toBe(
        "Last test: TypeScript script failed: queue depth 42.",
      );
    });

    it("fails on a compile error, and does not grade its rules", () => {
      const outcome = liveTestOutcome({
        result: scriptResult({ message: "Unexpected }" }),
        items: [
          {
            entryId: "s1",
            label: "TypeScript script",
            assertions: [{ id: "r", field: "success", operator: "isFalse" }],
            assertable: [{ field: "success", label: "Success", symptom: "had an unexpected value", kind: "boolean" }],
          },
        ],
      });
      expect(outcome.envelope.verdict).toBe("failed");
      expect(outcome.envelope.summary).toBe("Unexpected }");
      // A passing-looking rule cannot rescue an item that did not complete.
      expect(outcome.envelope.rules).toBeUndefined();
      expect(outcome.failing).toBe(0);
    });

    it("still fails when the item is no longer in the draft", () => {
      const outcome = liveTestOutcome({ result: scriptResult({ message: "boom" }), items: [] });
      expect(outcome.envelope.verdict).toBe("failed");
      expect(outcome.failedItems.map((item) => item.label)).toEqual(["TypeScript script"]);
    });
  });

  describe("the server's answer stands", () => {
    const stepRule = {
      ruleId: "check_out:0",
      field: "steps.check_out.statusCode",
      operator: "equals" as const,
      value: 200,
      state: "fail" as const,
      actual: "409",
      message: "Step check_out status should be 200, but was 409",
      itemId: "e1",
      severity: "unhealthy" as const,
      derived: true,
    };
    const down: ResultEnvelope = {
      ...result,
      verdict: "failed",
      summary: "Check out answered 409 instead of 200",
      rules: [stepRule],
      decidedBy: ["check_out:0"],
    };

    // Regression (LATE-1): the panel said "Passed. No rules yet" for a check that is down.
    it("for the checks of a step, which nobody wrote as rules", () => {
      const outcome = liveTestOutcome({
        result: down,
        items: [{ entryId: "e1", label: "Request", assertions: [], tested: [], assertable }],
      });
      expect(outcome.envelope).toBe(down);
      expect(describeLastTest({ outcome, stale: false })).toBe("Last test: 1 rule fails on its sample.");
    });

    it("and stays when a rule is added that passes", () => {
      const outcome = liveTestOutcome({
        result: down,
        items: [
          {
            entryId: "e1",
            label: "Request",
            assertions: [{ id: "a", field: "statusCode", operator: "equals", value: 200 }],
            tested: [],
            assertable,
          },
        ],
      });
      expect(outcome.envelope.verdict).toBe("failed");
      expect(outcome.envelope.decidedBy).toEqual(["check_out:0"]);
      expect(outcome.envelope.rules?.map((rule) => [rule.ruleId, rule.state])).toEqual([
        ["check_out:0", "fail"],
        ["a", "pass"],
      ]);
    });

    it("for a rule on a body the sample holds only in part, and a changed one asks for a new test", () => {
      const cut: ResultEnvelope = {
        verdict: "passed",
        summary: "Completed in 5 ms",
        sections: [
          { kind: "value", id: "e1", label: "Request", value: { statusCode: 200 } },
          { kind: "body", id: "e1:body", label: "Response body", text: '{"a":', byteLength: 99_999, truncatedAt: 5 },
        ],
        rules: [{ ruleId: "b", field: "body", jsonPath: "$.z", operator: "equals", value: 1, state: "pass", itemId: "e1" }],
      };
      const rule = { id: "b", field: "body", jsonPath: "$.z", operator: "equals" as const, value: 1 };
      const item = { entryId: "e1", label: "Request", assertable, tested: [rule] };
      const same = liveTestOutcome({ result: cut, items: [{ ...item, assertions: [rule] }] });
      expect(same.envelope.verdict).toBe("passed");
      const withOther = liveTestOutcome({
        result: cut,
        items: [{ ...item, assertions: [rule, { id: "c", field: "body", jsonPath: "$.y", operator: "exists" }] }],
      });
      expect(withOther.envelope.rules?.map((shown) => shown.ruleId)).toEqual(["b"]);
      expect(withOther.unchecked).toBe(1);
      expect(describeLastTest({ outcome: withOther, stale: false })).toBe(
        "Last test: test again to check the rules you changed.",
      );
    });
  });

  it("never ends the footer line in two full stops", () => {
    const outcome = liveTestOutcome({
      result: { ...result, verdict: "failed", itemErrors: [{ itemId: "e1", itemLabel: "Browser", message: "No match." }] },
      items: [],
    });
    expect(describeLastTest({ outcome, stale: false })).toBe("Last test: Browser failed: No match.");
  });
});
