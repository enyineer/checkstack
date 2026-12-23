import { describe, expect, it } from "bun:test";
import {
  describeStrategyCategory,
  StrategyCategory,
  strategyCategoryProblem,
} from "./strategy-category";

describe("strategy categories", () => {
  it("lets a plugin add its own group, after the platform's and before Other", () => {
    const own = describeStrategyCategory({
      category: "acme.mainframes",
      categoryLabel: "Mainframes",
    });
    expect(own).toMatchObject({ id: "acme.mainframes", label: "Mainframes" });
    const order = (category: StrategyCategory) =>
      describeStrategyCategory({ category }).order;
    expect(own.order).toBeGreaterThan(order(StrategyCategory.OBSERVABILITY));
    expect(own.order).toBeLessThan(order(StrategyCategory.OTHER));
  });

  it("never lets a strategy rename a platform category", () => {
    expect(
      describeStrategyCategory({
        category: StrategyCategory.DATABASE,
        categoryLabel: "My databases",
      }).label,
    ).toBe("Databases");
  });

  it("explains a category the plugin may not use", () => {
    const problem = (category: string, categoryLabel?: string) =>
      strategyCategoryProblem({ category, categoryLabel, pluginId: "acme" });
    expect(problem("database")).toBeUndefined();
    expect(problem("acme.mainframes", "Mainframes")).toBeUndefined();
    expect(problem("databse")).toContain("unknown category");
    expect(problem("other-plugin.group", "Group")).toContain("unknown category");
    expect(problem("acme.mainframes")).toContain("no categoryLabel");
  });
});
