import { describe, expect, test } from "bun:test";
import { presetForLevel, qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { catalogCapabilities } from "@checkstack/catalog-common";
import { sloAccess } from "./access";
import { sloCapabilities } from "./capabilities";

const all = [...Object.values(catalogCapabilities), ...Object.values(sloCapabilities)];

describe("slo capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(sloCapabilities).flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(sloAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "slo" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("only viewing SLOs is public-safe", () => {
    const publicSafe = Object.values(sloCapabilities)
      .filter((c) => c.publicSafe)
      .map((c) => c.id);
    expect(publicSafe).toEqual(["slo.viewSlos"]);
  });
});
