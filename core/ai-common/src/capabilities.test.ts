import { describe, expect, it } from "bun:test";
import { presetForLevel, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { aiAccess } from "./access";
import { aiCapabilities } from "./capabilities";

describe("aiCapabilities", () => {
  const capabilities = Object.values(aiCapabilities);

  it("passes the registry validator with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities })).toEqual([]);
  });

  it("claims every access rule of the plugin exactly once", () => {
    const claimed = capabilities.flatMap((capability) => capability.ruleIds);
    expect(new Set(claimed).size).toBe(claimed.length);
    const defined = flattenAccessRules(aiAccess).map((rule) => `${rule.pluginId}.${rule.id}`);
    expect([...claimed].toSorted()).toEqual([...defined].toSorted());
  });

  it("is never public-safe (platform settings, never for anonymous visitors)", () => {
    expect(capabilities.some((capability) => capability.publicSafe)).toBe(false);
  });

  it("lets a Viewer chat: using the assistant is a view capability", () => {
    expect(aiCapabilities.useAssistant.level).toBe("view");
    const viewer = presetForLevel({ level: "view", registry: capabilities });
    expect(viewer.capabilityIds).toContain("ai.useAssistant");
    expect(viewer.capabilityIds).not.toContain("ai.manageSkills");
  });

  it("grants chat, skill and memory recall by default to signed-in users", () => {
    expect(aiAccess.chatUse.isDefault).toBe(true);
    expect(aiAccess.skillRead.isDefault).toBe(true);
    expect(aiAccess.memoryRead.isDefault).toBe(true);
    expect(aiAccess.memoryManage.isDefault).toBeUndefined();
    expect(aiAccess.skillManage.isDefault).toBeUndefined();
  });

  it("keeps no verb in a rule's resource name", () => {
    for (const rule of flattenAccessRules(aiAccess)) expect(rule.resource).not.toContain("-create");
  });
});
