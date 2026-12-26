import { describe, expect, it } from "bun:test";

import {
  CreateDependencyInputSchema,
  IMPACT_TYPE_LABELS,
  ImpactTypeSchema,
  UpdateDependencyInputSchema,
  duplicateScopeCellIndexes,
} from "./schemas";

/**
 * The generated AI dry run of `dependency.createDependency` /
 * `updateDependency` validates the draft against these input schemas, so these
 * cases are what an agent (and the editor) is told: a valid draft passes, and
 * each kind of invalid draft is rejected with a path.
 */
const SOURCE = "11111111-1111-4111-8111-111111111111";
const TARGET = "22222222-2222-4222-8222-222222222222";
const CHECK = "33333333-3333-4333-8333-333333333333";

describe("dependency drafts", () => {
  it("accepts a valid draft with distinct scope cells", () => {
    const parsed = CreateDependencyInputSchema.safeParse({
      sourceSystemId: SOURCE,
      targetSystemId: TARGET,
      impactType: "critical",
      healthCheckRules: [
        { overrideImpactType: "critical" },
        { healthCheckId: CHECK, overrideImpactType: "degraded" },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a system depending on itself", () => {
    const parsed = CreateDependencyInputSchema.safeParse({
      sourceSystemId: SOURCE,
      targetSystemId: SOURCE,
      impactType: "critical",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects an unknown impact type", () => {
    const parsed = CreateDependencyInputSchema.safeParse({
      sourceSystemId: SOURCE,
      targetSystemId: TARGET,
      impactType: "fatal",
    });
    expect(parsed.error?.issues[0]?.path).toEqual(["impactType"]);
  });

  it("rejects two scope cells on one slice, pointing at the later one", () => {
    const parsed = CreateDependencyInputSchema.safeParse({
      sourceSystemId: SOURCE,
      targetSystemId: TARGET,
      impactType: "critical",
      healthCheckRules: [
        { healthCheckId: CHECK, overrideImpactType: "critical" },
        { healthCheckId: CHECK, environmentId: null, overrideImpactType: "degraded" },
      ],
    });
    expect(parsed.error?.issues.map((issue) => issue.path)).toEqual([["healthCheckRules", 1]]);
  });

  it("applies the same rule on update", () => {
    const parsed = UpdateDependencyInputSchema.safeParse({
      id: CHECK,
      systemId: SOURCE,
      healthCheckRules: [{ overrideImpactType: "critical" }, { overrideImpactType: "critical" }],
    });
    expect(parsed.error?.issues.map((issue) => issue.path)).toEqual([["healthCheckRules", 1]]);
  });
});

describe("duplicateScopeCellIndexes", () => {
  it("treats a missing axis as any", () => {
    expect(
      duplicateScopeCellIndexes([{}, { healthCheckId: null, environmentId: null }, { environmentId: "e" }]),
    ).toEqual([1]);
  });
});

describe("IMPACT_TYPE_LABELS", () => {
  it("labels every impact type", () => {
    for (const impactType of ImpactTypeSchema.options) {
      expect(IMPACT_TYPE_LABELS[impactType].label.length).toBeGreaterThan(0);
    }
  });
});
