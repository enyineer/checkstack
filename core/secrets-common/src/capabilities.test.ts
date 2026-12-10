import { describe, expect, it } from "bun:test";
import { qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";

import { secretsAccess } from "./access";
import { secretsCapabilities } from "./capabilities";
import { pluginMetadata } from "./plugin-metadata";

describe("secretsCapabilities", () => {
  const capabilities = Object.values(secretsCapabilities);

  it("is a valid registry", () => {
    expect(validateCapabilityRegistry({ capabilities })).toEqual([]);
  });

  it("claims every access rule of the plugin", () => {
    const claimed = new Set(capabilities.flatMap((c) => c.ruleIds));
    for (const rule of flattenAccessRules(secretsAccess)) {
      expect(claimed.has(qualifyAccessRuleId(pluginMetadata, rule))).toBe(true);
    }
  });

  it("keeps using secrets in configuration at edit level and managing at admin", () => {
    expect(secretsCapabilities.useInConfiguration.level).toBe("edit");
    expect(secretsCapabilities.useInConfiguration.requires).toEqual([
      secretsCapabilities.viewNames.id,
    ]);
    expect(secretsCapabilities.manage.level).toBe("admin");
  });

  it("is never public-safe", () => {
    expect(capabilities.some((c) => c.publicSafe)).toBe(false);
  });
});
