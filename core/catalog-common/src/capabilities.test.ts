import { describe, expect, test } from "bun:test";
import { presetForLevel, qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { catalogAccess } from "./access";
import { catalogCapabilities } from "./capabilities";

const all = [...Object.values(catalogCapabilities)];

describe("catalog capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(catalogCapabilities).flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(catalogAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "catalog" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("only viewing is public-safe", () => {
    const publicSafe = Object.values(catalogCapabilities)
      .filter((c) => c.publicSafe)
      .map((c) => c.id);
    expect(publicSafe).toEqual(["catalog.viewSystems"]);
  });

  test("the Viewer preset sees systems but cannot edit them", () => {
    const viewer = presetForLevel({ level: "view", registry: all });
    expect(viewer.capabilityIds).toContain("catalog.viewSystems");
    expect(viewer.capabilityIds).not.toContain("catalog.editSystems");
    const editor = presetForLevel({ level: "edit", registry: all });
    expect(editor.capabilityIds).toContain("catalog.editSystems");
  });
});
