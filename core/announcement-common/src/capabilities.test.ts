import { describe, expect, test } from "bun:test";
import { qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { announcementAccess } from "./access";
import { announcementCapabilities } from "./capabilities";

const all = Object.values(announcementCapabilities);

describe("announcement capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = all.flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(announcementAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "announcement" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("nothing here is public-safe and a platform plugin requires no domain capability", () => {
    for (const capability of all) {
      expect(capability.publicSafe).toBe(false);
      for (const required of capability.requires) {
        expect(required.startsWith("announcement.")).toBe(true);
      }
    }
  });
});
