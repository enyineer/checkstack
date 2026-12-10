import { describe, expect, test } from "bun:test";
import { presetForLevel, qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { catalogCapabilities } from "@checkstack/catalog-common";
import { dependencyAccess } from "./access";
import { dependencyCapabilities } from "./capabilities";

const all = [...Object.values(catalogCapabilities), ...Object.values(dependencyCapabilities)];

describe("dependency capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(dependencyCapabilities).flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(dependencyAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "dependency" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("View dependencies claims the dependency read rule and is guest-safe", () => {
    expect(dependencyCapabilities.viewDependencies.rules).toContain(
      dependencyAccess.dependency.read,
    );
    expect(dependencyCapabilities.viewDependencies.publicSafe).toBe(true);
  });
});
