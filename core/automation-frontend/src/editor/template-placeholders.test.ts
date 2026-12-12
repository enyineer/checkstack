import { describe, expect, it } from "bun:test";
import { findTemplatePlaceholders } from "./template-placeholders";

describe("findTemplatePlaceholders in outcome targets", () => {
  it("blocks Save for a placeholder in a trigger target, its exclude and an outcome condition", () => {
    const issues = findTemplatePlaceholders({
      triggers: [
        {
          event: "healthcheck.system_becomes_unhealthy",
          target: {
            groups: ["REPLACE_GROUP"],
            exclude: { systems: ["REPLACE_EXCLUDED_SYSTEM"] },
          },
          behavior: "each",
          config: { includeDegraded: true },
        },
      ],
      conditions: [
        {
          not: {
            outcome: {
              id: "maintenance.maintenance_starts",
              target: { systems: ["REPLACE_SYSTEM"] },
            },
          },
        },
      ],
      actions: [],
    });
    expect(issues.map((issue) => issue.path)).toEqual([
      ["triggers", 0, "target", "groups", 0],
      ["triggers", 0, "target", "exclude", "systems", 0],
      ["conditions", 0, "not", "outcome", "target", "systems", 0],
    ]);
    expect(issues[0]?.message).toBe(
      "Replace the template placeholder REPLACE_GROUP with a real value.",
    );
  });

  it("accepts a target the operator filled in", () => {
    expect(
      findTemplatePlaceholders({
        triggers: [
          { event: "slo.error_budget_below", target: { systems: ["8f0c1d2e"] } },
        ],
        actions: [],
      }),
    ).toEqual([]);
  });
});
