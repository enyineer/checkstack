import { describe, expect, it } from "bun:test";
import { validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { authAccess } from "./access";
import { authCapabilities } from "./capabilities";

describe("authCapabilities", () => {
  const capabilities = Object.values(authCapabilities);

  it("passes the registry validator with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities })).toEqual([]);
  });

  it("claims every access rule of the plugin exactly once", () => {
    const claimed = capabilities.flatMap((capability) => capability.ruleIds);
    expect(new Set(claimed).size).toBe(claimed.length);
    const defined = flattenAccessRules(authAccess).map((rule) => `${rule.pluginId}.${rule.id}`);
    expect([...claimed].toSorted()).toEqual([...defined].toSorted());
  });

  it("is never public-safe (platform settings, never for anonymous visitors)", () => {
    expect(capabilities.some((capability) => capability.publicSafe)).toBe(false);
  });

  it("keeps verbs out of resource names (rule ids are <noun>.<level>)", () => {
    for (const rule of flattenAccessRules(authAccess)) {
      expect(rule.id).toMatch(/^[a-z]+\.(read|operate|manage)$/);
    }
  });

  it("puts every auth capability at the admin level", () => {
    for (const capability of capabilities) expect(capability.level).toBe("admin");
  });
});
