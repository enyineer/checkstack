import { describe, expect, it } from "bun:test";
import type { CollectorDto } from "@checkstack/healthcheck-common";
import type { AssertableFieldDto } from "@checkstack/common";
import {
  describePickedRule,
  draftViewerKinds,
  ruleFromPick,
  splitPickPath,
  suggestRuleForValue,
  scriptTestPickForEntry,
} from "./test-now.logic";

describe("draftViewerKinds", () => {
  it("maps entries whose collector names a viewer", () => {
    const collectors = [
      { id: "tls.cert", result: { assertable: [], defaults: [], viewer: "tlsCertificateChain" } },
      { id: "http.request", result: { assertable: [], defaults: [] } },
    ] as unknown as CollectorDto[];
    const kinds = draftViewerKinds({
      entries: [
        { id: "e1", collectorId: "tls.cert" },
        { id: "e2", collectorId: "http.request" },
      ],
      collectors,
    });
    expect([...kinds]).toEqual([["e1", "tlsCertificateChain"]]);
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
    { field: "statusCode", label: "Status code", kind: "number" },
    { field: "tags", label: "Tags", kind: "list" },
    { field: "ok", label: "OK", kind: "boolean" },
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
    expect(suggestRuleForValue(503)).toEqual({ operator: "equals", expectedType: "number", withValue: true });
    expect(suggestRuleForValue("200")).toEqual({ operator: "equals", withValue: true });
    expect(suggestRuleForValue("up")).toEqual({ operator: "equals", expectedType: "string", withValue: true });
    expect(suggestRuleForValue("x".repeat(500))).toEqual({ operator: "isNotEmpty", withValue: false });
    expect(suggestRuleForValue(false)).toEqual({ operator: "isFalse", withValue: false });
    expect(suggestRuleForValue(null)).toEqual({ operator: "isNull", withValue: false });
    expect(suggestRuleForValue([])).toEqual({ operator: "isEmpty", withValue: false });
    expect(suggestRuleForValue({ a: 1 })).toEqual({ operator: "exists", withValue: false });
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

describe("scriptTestPickForEntry", () => {
  it("aims a script test pick at its check item, so it becomes a rule there", () => {
    const pick = scriptTestPickForEntry({
      pick: { sectionId: "result", path: "$.exitCode", value: 0 },
      entryId: "e1",
    });
    expect(pick.sectionId).toBe("e1");
    const made = ruleFromPick({ pick, entryIds: ["e1"] });
    expect(made?.entryId).toBe("e1");
    expect(made?.rule.field).toBe("exitCode");
  });

  it("leaves a pick of another section alone", () => {
    const pick = { sectionId: "e2:body", path: "$.a", value: 1 };
    expect(scriptTestPickForEntry({ pick, entryId: "e1" })).toBe(pick);
  });
});
