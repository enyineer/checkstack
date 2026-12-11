import { describe, expect, it } from "bun:test";
import type { AssertableFieldDto, ResultEnvelope } from "@checkstack/common";
import { evaluateDraft } from "../rules/rule-verdict.logic";
import type { AssertionItemInput } from "../rules/rule-tree.logic";
import { describeLastTest, liveTestOutcome } from "./live-test.logic";

const assertable: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", kind: "number" },
  { field: "body", label: "Response body", kind: "json" },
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
    expect(outcome.serverOutcome).toBe("Request completed");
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
      "Last test: the request completed (sample from before your latest changes).",
    );
  });

  it("keeps a transport failure as is: rules do not apply", () => {
    const failed: ResultEnvelope = { verdict: "transportFailure", summary: "Connection refused", sections: [] };
    const outcome = liveTestOutcome({ result: failed, items: [] });
    expect(outcome.envelope).toBe(failed);
    expect(outcome.ran).toBe(false);
    expect(outcome.serverOutcome).toBe("Request failed: Connection refused");
    expect(describeLastTest({ outcome, stale: false })).toBe("Last test: the request failed.");
  });

  it("counts failing rules for the footer", () => {
    const outcome = liveTestOutcome({
      result,
      items: [{ entryId: "e1", label: "Request", assertions: noneOf200, assertable }],
    });
    expect(describeLastTest({ outcome, stale: false })).toBe("Last test: 1 rule fails on its sample.");
  });
});
