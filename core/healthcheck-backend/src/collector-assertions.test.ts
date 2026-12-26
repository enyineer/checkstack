import { describe, expect, it } from "bun:test";
import { defineCollectorResult } from "@checkstack/common";
import { foldOutcomesIntoStats } from "@checkstack/healthcheck-common";
import { z } from "zod";
import { evaluateCollectorAssertionOutcomes } from "./collector-assertions";

const contract = defineCollectorResult({
  schema: z.object({
    statusCode: z.number(),
    responseTimeMs: z.number(),
    body: z.string().optional(),
  }),
  assertable: {
    statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" },
    responseTimeMs: { label: "Response time", symptom: "had an unexpected value", kind: "duration", unit: "ms" },
    body: { label: "Response body", symptom: "had an unexpected value", kind: "json" },
  },
});

const result = {
  statusCode: 200,
  responseTimeMs: 812,
  body: JSON.stringify({ status: "degraded", items: [{ s: "up" }, { s: "down" }] }),
};

describe("evaluateCollectorAssertionOutcomes", () => {
  it("returns healthy with no rules", () => {
    const evaluation = evaluateCollectorAssertionOutcomes({ assertions: undefined, result, contract });
    expect(evaluation.verdict).toBe("healthy");
    expect(evaluation.outcomes).toEqual([]);
  });

  it("records the value's type and the match mode, so a display can say the rule as written", () => {
    const evaluation = evaluateCollectorAssertionOutcomes({
      assertions: [
        { field: "statusCode", operator: "lessThan", value: 400 },
        { field: "body", jsonPath: "$.items[*].s", match: "any", operator: "equals", value: "down" },
        { field: "body", jsonPath: "$.items[*].s", match: "index", index: 1, operator: "equals", value: "down" },
      ],
      result,
      contract,
    });
    expect(evaluation.outcomes[0]).toMatchObject({ value: "400", valueType: "number" });
    expect(evaluation.outcomes[0]?.match).toBeUndefined();
    expect(evaluation.outcomes[1]).toMatchObject({ value: "down", valueType: "string", match: "any" });
    expect(evaluation.outcomes[2]).toMatchObject({ match: "index", index: 1 });
  });

  it("uses the contract's labels and units in messages, never internal names", () => {
    const evaluation = evaluateCollectorAssertionOutcomes({
      assertions: [{ field: "responseTimeMs", operator: "lessThan", value: 500 }],
      result,
      contract,
    });
    expect(evaluation.verdict).toBe("unhealthy");
    expect(evaluation.firstFailureMessage).toBe(
      "Response time should be less than 500 ms, but was 812 ms",
    );
    expect(evaluation.firstFailureMessage).not.toContain("__jsonpath__");
  });

  it("a degraded-severity failure makes the collector degraded, not unhealthy", () => {
    const evaluation = evaluateCollectorAssertionOutcomes({
      assertions: [
        { field: "statusCode", operator: "equals", value: 200 },
        { field: "responseTimeMs", operator: "lessThan", value: 500, severity: "degraded" },
      ],
      result,
      contract,
    });
    expect(evaluation.verdict).toBe("degraded");
    expect(evaluation.record.decidedBy).toHaveLength(1);
    expect(evaluation.outcomes.map((outcome) => outcome.severity)).toEqual([
      "unhealthy",
      "degraded",
    ]);
  });

  it("worst failing severity wins", () => {
    const evaluation = evaluateCollectorAssertionOutcomes({
      assertions: [
        { field: "responseTimeMs", operator: "lessThan", value: 500, severity: "degraded" },
        { field: "statusCode", operator: "equals", value: 500 },
      ],
      result,
      contract,
    });
    expect(evaluation.verdict).toBe("unhealthy");
  });

  it("stores ids, state, reason, typed actual and the failing item path", () => {
    const evaluation = evaluateCollectorAssertionOutcomes({
      assertions: [
        { id: "r1", field: "body", jsonPath: "$.items[*].s", operator: "equals", value: "up", match: "every" },
      ],
      result,
      contract,
    });
    const [outcome] = evaluation.outcomes;
    expect(outcome?.ruleId).toBe("r1");
    expect(outcome?.state).toBe("fail");
    expect(outcome?.actual).toBe('"down"');
    expect(outcome?.actualType).toBe("string");
    expect(outcome?.actualPath).toBe("$.items[1].s");
  });

  it("reads the legacy editor field `body.$` as the body JSONPath source", () => {
    const evaluation = evaluateCollectorAssertionOutcomes({
      assertions: [{ field: "body.$", jsonPath: "$.status", operator: "equals", value: "degraded" }],
      result,
      contract,
    });
    expect(evaluation.verdict).toBe("healthy");
  });

  it("a missing field fails unless optional, and a skipped rule is not counted", () => {
    const failing = evaluateCollectorAssertionOutcomes({
      assertions: [{ field: "body", jsonPath: "$.missing", operator: "equals", value: 1 }],
      result,
      contract,
    });
    expect(failing.verdict).toBe("unhealthy");
    expect(failing.outcomes[0]?.reason).toBe("notFound");

    const skipped = evaluateCollectorAssertionOutcomes({
      assertions: [{ field: "body", jsonPath: "$.missing", operator: "equals", value: 1, optional: true }],
      result,
      contract,
    });
    expect(skipped.verdict).toBe("healthy");
    expect(skipped.outcomes[0]?.state).toBe("skipped");
    const stats = foldOutcomesIntoStats({
      stats: undefined,
      collectorEntryId: "e1",
      outcomes: skipped.outcomes,
    });
    expect(Object.keys(stats.e1 ?? {})).toHaveLength(0);
  });

  it("records group outcomes in the verdict record", () => {
    const evaluation = evaluateCollectorAssertionOutcomes({
      assertions: [
        {
          kind: "group",
          id: "g1",
          mode: "any",
          severity: "degraded",
          rules: [
            { field: "statusCode", operator: "equals", value: 500 },
            { field: "statusCode", operator: "equals", value: 503 },
          ],
        },
      ],
      result,
      contract,
    });
    expect(evaluation.verdict).toBe("degraded");
    expect(evaluation.record.groups[0]).toMatchObject({ groupId: "g1", state: "fail" });
    expect(evaluation.outcomes.every((outcome) => outcome.groupId === "g1")).toBe(true);
  });
});
