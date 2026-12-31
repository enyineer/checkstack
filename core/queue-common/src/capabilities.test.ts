import { describe, expect, it } from "bun:test";
import { validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { queueAccess } from "./access";
import { queueCapabilities } from "./capabilities";

describe("queueCapabilities", () => {
  const capabilities = Object.values(queueCapabilities);

  it("passes the registry validator with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities })).toEqual([]);
  });

  it("claims every access rule of the plugin exactly once", () => {
    const claimed = capabilities.flatMap((capability) => capability.ruleIds);
    expect(new Set(claimed).size).toBe(claimed.length);
    const defined = flattenAccessRules(queueAccess).map((rule) => `${rule.pluginId}.${rule.id}`);
    expect([...claimed].toSorted()).toEqual([...defined].toSorted());
  });

  it("is never public-safe (platform settings, never for anonymous visitors)", () => {
    expect(capabilities.some((capability) => capability.publicSafe)).toBe(false);
  });
});
