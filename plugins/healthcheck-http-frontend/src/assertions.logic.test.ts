import { describe, expect, it } from "bun:test";
import { stepAssertionSchema, STEP_ASSERTION_FIELDS } from "@checkstack/healthcheck-http-common";
import { STEP_ASSERTABLE, assertionsToRules, rulesToAssertions } from "./assertions.logic";

describe("STEP_ASSERTABLE", () => {
  it("offers exactly the fields a stored step assertion may read", () => {
    expect(STEP_ASSERTABLE.map((field) => field.field).toSorted()).toEqual([...STEP_ASSERTION_FIELDS].toSorted());
  });
});

describe("assertionsToRules", () => {
  it("gives every rule an id and keeps the ones it has", () => {
    const rules = assertionsToRules({
      assertions: [
        { field: "statusCode", operator: "equals", value: 200 },
        { id: "rule-1", field: "ok", operator: "isTrue" },
        { field: "body", jsonPath: "$.name", operator: "equals", value: "x" },
      ],
    });
    expect(rules.map((rule) => ("id" in rule ? rule.id : undefined))).toEqual(["rule-2", "rule-1", "rule-3"]);
  });
});

describe("rulesToAssertions", () => {
  it("round-trips a rule, including match mode and optional", () => {
    const stored = [
      { id: "rule-1", field: "body" as const, jsonPath: "$.items[*].status", operator: "equals" as const, value: "ok", match: "every" as const, optional: true },
    ];
    const back = rulesToAssertions({ rules: assertionsToRules({ assertions: stored }) });
    expect(back).toEqual(stored);
    expect(stepAssertionSchema.safeParse(back[0]).success).toBe(true);
  });

  it("drops groups and rules a step cannot hold", () => {
    expect(
      rulesToAssertions({
        rules: [
          { kind: "group", id: "g", mode: "all", rules: [{ field: "statusCode", operator: "equals", value: 200 }] },
          { id: "r", field: "notAField", operator: "equals", value: 1 },
          { id: "ok", field: "statusCode", operator: "lessThan", value: 400 },
        ],
      }),
    ).toEqual([{ id: "ok", field: "statusCode", operator: "lessThan", value: 400 }]);
  });
});
