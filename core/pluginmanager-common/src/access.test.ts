import { describe, expect, it } from "bun:test";
import { flattenAccessRules } from "@checkstack/common";

import { pluginManagerAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

describe("pluginManagerAccess", () => {
  it("exposes exactly one manage rule covering install and uninstall", () => {
    expect(pluginManagerAccess.manage.id).toBe("plugin.manage");
    expect(flattenAccessRules(pluginManagerAccess)).toHaveLength(2);
  });

  it("has unique qualified ids (no collapsed grants in the role editor)", () => {
    const qualifiedIds = flattenAccessRules(pluginManagerAccess).map(
      (rule) => `${pluginMetadata.pluginId}.${rule.id}`,
    );
    expect(new Set(qualifiedIds).size).toBe(qualifiedIds.length);
  });
});
