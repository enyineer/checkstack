import { describe, expect, test } from "bun:test";
import { presetForLevel, qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { triageAccess } from "./access";
import { triageCapabilities } from "./capabilities";

const all = [...Object.values(triageCapabilities)];

describe("triage capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(triageCapabilities).flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(triageAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "triage" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("viewing issues and wall screens are public-safe, acting on them is not", () => {
    const publicSafe = Object.values(triageCapabilities)
      .filter((c) => c.publicSafe)
      .map((c) => c.id)
      .toSorted();
    expect(publicSafe).toEqual(["triage.viewIssues", "triage.viewWalls"]);
  });

  test("acknowledging is the operate level and wall links are admin", () => {
    expect(triageCapabilities.acknowledgeIssues.level).toBe("operate");
    expect(triageCapabilities.manageWallLinks.level).toBe("admin");
    const responder = presetForLevel({ level: "operate", registry: all });
    expect(responder.capabilityIds).toContain("triage.acknowledgeIssues");
    expect(responder.capabilityIds).not.toContain("triage.manageWallLinks");
  });

  test("a triage capability never requires a domain capability", () => {
    for (const capability of Object.values(triageCapabilities)) {
      for (const required of capability.requires) {
        expect(required.startsWith("triage.")).toBe(true);
      }
    }
  });
});
