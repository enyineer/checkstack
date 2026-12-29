import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { evaluateRule } from "./evaluate";
import { needsLegacyComparison } from "./legacy-rule";
import { RuleOperatorSchema, RuleValueSchema, type GroupMemberRule } from "./model";
import { isIndefiniteJsonPath } from "./json-path";
import { validateAssertionSet } from "./validate";

/**
 * The fixture holds verdicts RECORDED FROM THE RELEASED 0.149.0 EVALUATOR
 * (`evaluateCollectorAssertionOutcomes`), every operator against every kind of
 * value. A rule converted by the upgrade must give the same verdict.
 */
const GoldenSchema = z.array(
  z.object({
    path: z.string().optional(),
    operator: RuleOperatorSchema,
    value: RuleValueSchema.optional(),
    cases: z.array(z.tuple([z.record(z.string(), z.unknown()), z.union([z.literal(0), z.literal(1)])])),
  }),
);

const golden: unknown = JSON.parse(
  readFileSync(path.join(import.meta.dir, "__fixtures__", "rules-0.149.json"), "utf8"),
);

/** The rule as healthcheck migrations 0026 and 0029 store it. */
function upgraded({
  path: jsonPath,
  operator,
  value,
}: Pick<GroupMemberRule, "operator" | "value"> & { path?: string }): GroupMemberRule {
  return {
    id: "m0123abc",
    field: "f",
    operator,
    ...(jsonPath ? { jsonPath } : {}),
    ...(value === undefined ? {} : { value }),
    optional: false,
    expectedType: jsonPath ? "any" : typeof value === "number" ? "number" : "any",
    ...(jsonPath && isIndefiniteJsonPath(jsonPath) ? { match: "every" as const } : {}),
    ...(needsLegacyComparison({ rule: { field: "f", jsonPath, operator, value } })
      ? { legacyComparison: true }
      : {}),
  };
}

describe("rules written before 1.0", () => {
  it("give the verdict of 0.149.0 for every operator and value", () => {
    const differences: string[] = [];
    let compared = 0;
    for (const { path: jsonPath, operator, value, cases } of GoldenSchema.parse(golden)) {
      for (const [result, passed] of cases) {
        compared += 1;
        const outcome = evaluateRule({ rule: upgraded({ path: jsonPath, operator, value }), result });
        if ((outcome.state === "pass") !== (passed === 1)) {
          differences.push(`${jsonPath ?? "plain"} ${operator} ${JSON.stringify(value)} on ${JSON.stringify(result)}`);
        }
      }
    }
    expect(compared).toBeGreaterThan(3000);
    expect(differences).toEqual([]);
  });

  it("match a pattern with inline flags, which are the only way to ignore case", () => {
    for (const legacyComparison of [true, undefined]) {
      const verdict = (value: string) =>
        evaluateRule({
          rule: { ...upgraded({ operator: "matches", value }), legacyComparison },
          result: { f: "OK all good, no ERROR" },
        }).state;
      expect(verdict("(?i:service unavailable|error)")).toBe("pass");
      expect(verdict("^(?i:ok)")).toBe("pass");
      expect(verdict("(?i:timeout)")).toBe("fail");
      expect(verdict("^(?-i:ok)")).toBe("fail");
    }
  });

  it("differ from a new rule where 1.0 changed the comparison", () => {
    const rule = upgraded({ path: "$.error", operator: "notEquals", value: "fatal" });
    const result = { f: '{"status":"up"}' };
    expect(evaluateRule({ rule, result }).state).toBe("pass");
    expect(evaluateRule({ rule: { ...rule, legacyComparison: undefined }, result }).state).toBe("fail");
  });

  it("stay valid on save although a new rule would be refused", () => {
    const rule = {
      ...upgraded({ path: "$.items[*].status", operator: "includes", value: "up" }),
      match: undefined,
      severity: "unhealthy" as const,
    };
    expect(validateAssertionSet({ set: [rule] })).toEqual([]);
    expect(validateAssertionSet({ set: [{ ...rule, legacyComparison: undefined }] })).not.toEqual([]);
  });
});
