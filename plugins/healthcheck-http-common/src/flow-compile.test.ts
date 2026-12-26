import { describe, expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { compileFlowRules, locateStepAssertion } from "./flow-compile";
import type { FlowStep } from "./flow-model";

const steps: FlowStep[] = [
  {
    type: "request",
    id: "login",
    name: "Log in",
    method: "POST",
    url: "https://x.test/login",
    assertions: [
      { field: "statusCode", operator: "equals", value: 200 },
      { field: "body", jsonPath: "$.token", operator: "isNotEmpty" },
      { field: "headers", jsonPath: '$["content-type"]', operator: "contains", value: "json" },
      { field: "body", operator: "notContains", value: "error" },
    ],
  },
  { type: "request", id: "me", name: "Me", method: "GET", url: "https://x.test/me" },
];

function grade(result: Record<string, unknown>) {
  return evaluateAssertionSet({
    set: normalizeAssertionSet(compileFlowRules({ steps })),
    result,
  });
}

const goodResult = {
  "steps.login.statusCode": 200,
  "steps.login.ok": true,
  "steps.me.ok": true,
  success: true,
  responses: {
    login: {
      body: '{"token":"abc"}',
      json: { token: "abc" },
      headers: { "content-type": "application/json" },
    },
  },
};

describe("compileFlowRules", () => {
  it("locates fields and body/header paths", () => {
    expect(locateStepAssertion({ stepId: "a", assertion: { field: "statusCode" } })).toEqual({
      field: "steps.a.statusCode",
    });
    expect(
      locateStepAssertion({ stepId: "a", assertion: { field: "body", jsonPath: "$.d.id" } }),
    ).toEqual({ field: "responses", jsonPath: '$["a"]["json"].d.id' });
    expect(locateStepAssertion({ stepId: "a", assertion: { field: "body" } })).toEqual({
      field: "responses",
      jsonPath: '$["a"]["body"]',
    });
  });

  it("passes a healthy flow", () => {
    expect(grade(goodResult).verdict).toBe("healthy");
  });

  it("a 401 at a step is a failed rule on the metric, named for the step", () => {
    const evaluation = grade({ ...goodResult, "steps.login.statusCode": 401 });
    expect(evaluation.verdict).toBe("unhealthy");
    expect(evaluation.summary).toContain("steps.login.statusCode");
  });

  it("a body notContains rule fails when the text is present", () => {
    const evaluation = grade({
      ...goodResult,
      responses: { login: { ...goodResult.responses.login, body: '{"error":"x"}' } },
    });
    expect(evaluation.verdict).toBe("unhealthy");
  });

  it("a step without assertions must be ok", () => {
    expect(grade({ ...goodResult, "steps.me.ok": false }).verdict).toBe("unhealthy");
  });

  it("a missing value in an executed step fails (it is not skipped)", () => {
    const evaluation = grade({
      ...goodResult,
      responses: { login: { body: "{}", json: {}, headers: {} } },
    });
    expect(evaluation.verdict).toBe("unhealthy");
  });

  it("skipped steps contribute no rules, but the flow-level rule fails", () => {
    const rules = compileFlowRules({ steps, skippedStepIds: ["me"] });
    expect(rules.map((rule) => rule.id)).not.toContain("me:ok");
    const evaluation = evaluateAssertionSet({
      set: normalizeAssertionSet(rules),
      result: {
        success: false,
        "steps.login.statusCode": 200,
        responses: goodResult.responses,
      },
    });
    expect(evaluation.verdict).toBe("unhealthy");
  });

  it("passes match mode, index and optional through to the compiled rule and keeps the editor's id out of it", () => {
    const rules = compileFlowRules({
      steps: [
        {
          type: "request",
          id: "list",
          name: "List",
          method: "GET",
          url: "https://x.test/items",
          assertions: [
            {
              id: "rule-1",
              field: "body",
              jsonPath: "$.items[*].status",
              operator: "equals",
              value: "ok",
              match: "every",
              optional: true,
            },
            { field: "body", jsonPath: "$.items[*].id", operator: "isNotEmpty", match: "index", index: 2 },
          ],
        },
      ],
    });
    expect(rules[0]).toMatchObject({ id: "list:0", match: "every", optional: true });
    expect(rules[1]).toMatchObject({ id: "list:1", match: "index", index: 2 });
  });
});
