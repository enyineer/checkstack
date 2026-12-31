import { describe, expect, it } from "bun:test";
import { validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { integrationCapabilities } from "@checkstack/integration-common";

import { automationAccess, automationSettingsAccess } from "./access";
import { automationCapabilities } from "./capabilities";
import { pluginMetadata } from "./plugin-metadata";

describe("automationCapabilities", () => {
  const own = Object.values(automationCapabilities);
  // Include the capabilities this plugin requires from other plugins so
  // `requires` resolves.
  const registry = [
    ...own,
    ...Object.values(integrationCapabilities),
  ];

  it("is a valid registry with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: registry })).toEqual([]);
  });

  it("claims every access rule of the plugin exactly once", () => {
    const claimed = own.flatMap((c) => c.ruleIds);
    expect(new Set(claimed).size).toBe(claimed.length);
    for (const rule of [...flattenAccessRules(automationAccess), automationSettingsAccess]) {
      expect(claimed).toContain(rule.qualifiedId);
    }
  });

  it("claims no rule the plugin does not register", () => {
    const registered = new Set(
      [...flattenAccessRules(automationAccess), automationSettingsAccess].map((rule) => rule.qualifiedId),
    );
    for (const capability of own) {
      for (const ruleId of capability.ruleIds) {
        expect(registered.has(ruleId)).toBe(true);
      }
    }
  });

  it("is owned by the plugin and never public-safe", () => {
    for (const capability of own) {
      expect(capability.pluginId).toBe(pluginMetadata.pluginId);
      expect(capability.publicSafe).toBe(false);
    }
  });
});
