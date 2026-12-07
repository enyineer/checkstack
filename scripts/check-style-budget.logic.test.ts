import { describe, expect, it } from "bun:test";

import {
  STYLE_BUDGET_RULE_ID,
  buildBudget,
  compareBudget,
  countViolationsByPackage,
  formatComparison,
  packageKeyForFile,
  planUpdate,
  styleBudgetSchema,
} from "./check-style-budget.logic.ts";

const ROOT = "/repo";

describe("packageKeyForFile", () => {
  it("maps core and plugin files to their package", () => {
    expect(
      packageKeyForFile({ filePath: "/repo/core/ui/src/Card.tsx", rootDir: ROOT }),
    ).toBe("core/ui");
    expect(
      packageKeyForFile({
        filePath: "/repo/plugins/foo-frontend/src/a/b.tsx",
        rootDir: ROOT,
      }),
    ).toBe("plugins/foo-frontend");
  });

  it("ignores files outside workspace packages", () => {
    expect(
      packageKeyForFile({ filePath: "/repo/scripts/x.ts", rootDir: ROOT }),
    ).toBeUndefined();
    expect(
      packageKeyForFile({ filePath: "/elsewhere/core/ui/a.ts", rootDir: ROOT }),
    ).toBeUndefined();
  });
});

describe("countViolationsByPackage", () => {
  it("counts only the budget rule, per package, with sorted keys", () => {
    const counts = countViolationsByPackage({
      rootDir: ROOT,
      results: [
        {
          filePath: "/repo/core/ui/src/A.tsx",
          messages: [
            { ruleId: STYLE_BUDGET_RULE_ID },
            { ruleId: STYLE_BUDGET_RULE_ID },
            { ruleId: "react-hooks/exhaustive-deps" },
            { ruleId: null },
          ],
        },
        {
          filePath: "/repo/core/ui/src/B.tsx",
          messages: [{ ruleId: STYLE_BUDGET_RULE_ID }],
        },
        {
          filePath: "/repo/core/ai-frontend/src/C.tsx",
          messages: [{ ruleId: STYLE_BUDGET_RULE_ID }],
        },
        { filePath: "/repo/core/clean-frontend/src/D.tsx", messages: [] },
      ],
    });
    expect(counts).toEqual({ "core/ai-frontend": 1, "core/ui": 3 });
    expect(Object.keys(counts)).toEqual(["core/ai-frontend", "core/ui"]);
  });
});

describe("compareBudget", () => {
  it("reports increases, decreases and totals", () => {
    const comparison = compareBudget({
      baseline: { "core/a": 5, "core/b": 3, "core/c": 2 },
      current: { "core/a": 6, "core/b": 1, "core/new": 1 },
    });
    expect(comparison.increased).toEqual([
      { pkg: "core/a", baseline: 5, current: 6 },
      { pkg: "core/new", baseline: 0, current: 1 },
    ]);
    expect(comparison.decreased).toEqual([
      { pkg: "core/b", baseline: 3, current: 1 },
      { pkg: "core/c", baseline: 2, current: 0 },
    ]);
    expect(comparison.baselineTotal).toBe(10);
    expect(comparison.currentTotal).toBe(8);
  });

  it("is clean when nothing changed", () => {
    const comparison = compareBudget({
      baseline: { "core/a": 2 },
      current: { "core/a": 2 },
    });
    expect(comparison.increased).toEqual([]);
    expect(comparison.decreased).toEqual([]);
    expect(formatComparison({ comparison })[0]).toContain("holds");
  });
});

describe("formatComparison", () => {
  it("prints a failure block and a can-lower hint", () => {
    const lines = formatComparison({
      comparison: compareBudget({
        baseline: { "core/a": 1, "core/b": 4 },
        current: { "core/a": 3, "core/b": 2 },
      }),
    }).join("\n");
    expect(lines).toContain("core/a: 3 violations (budget 1, +2)");
    expect(lines).toContain("can lower the budget");
    expect(lines).toContain("core/b: 4 -> 2");
    expect(lines).toContain("Total: 5 (budget 5)");
  });
});

describe("planUpdate / buildBudget", () => {
  it("lowers freely and drops packages that reached zero", () => {
    const plan = planUpdate({
      baseline: { "core/a": 4, "core/b": 1 },
      current: { "core/a": 2 },
      allowIncrease: false,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.budget.packages).toEqual({ "core/a": 2 });
      expect(plan.budget.total).toBe(2);
      expect(styleBudgetSchema.parse(plan.budget)).toEqual(plan.budget);
    }
  });

  it("refuses to raise a ceiling without allowIncrease", () => {
    const plan = planUpdate({
      baseline: { "core/a": 1 },
      current: { "core/a": 2 },
      allowIncrease: false,
    });
    expect(plan).toEqual({
      ok: false,
      increased: [{ pkg: "core/a", baseline: 1, current: 2 }],
    });
  });

  it("raises when explicitly allowed", () => {
    const plan = planUpdate({
      baseline: {},
      current: { "core/a": 2 },
      allowIncrease: true,
    });
    expect(plan.ok && plan.budget.packages).toEqual({ "core/a": 2 });
  });

  it("builds a schema-valid document", () => {
    const budget = buildBudget({ counts: { "core/z": 1, "core/a": 0 } });
    expect(budget.rule).toBe(STYLE_BUDGET_RULE_ID);
    expect(budget.packages).toEqual({ "core/z": 1 });
  });
});
