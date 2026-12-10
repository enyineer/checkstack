import { mintToolName } from "@checkstack/common";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { definePluginMetadata } from "@checkstack/common";
import { AiToolEffectSchema } from "@checkstack/ai-common";
import { createAiToolRegistry } from "./tool-registry";
import {
  createGuidanceExtensionPoint,
  createRegistryExtensionPoints,
} from "./registry-wiring";
import { createGuidanceRegistry } from "./guidance";
import type { RegisteredAiTool } from "./tool-registry";

function handAuthoredTool(): RegisteredAiTool {
  return {
    // Unqualified name - the extension point must qualify it with the plugin id.
    name: "propose",
    description: "Propose an automation from natural language.",
    effect: "mutate",
    input: z.object({ prompt: z.string() }),
    requiredAccessRules: ["automation.automation.manage"],
    execute: () => Promise.resolve({}),
  };
}

describe("createRegistryExtensionPoints (end-to-end registration)", () => {
  test("registerTool qualifies an unqualified name, registered provider-safe", () => {
    const registry = createAiToolRegistry();
    const { toolExtensionPoint: createTool } = createRegistryExtensionPoints({ registry });

    createTool({ plugin: definePluginMetadata({ pluginId: "automation" }) }).register(handAuthoredTool());

    // Qualified to `automation.propose`, then normalized to the provider-safe
    // name set (the "." the provider rejects becomes "_").
    expect(registry.hasTool(mintToolName("automation_propose"))).toBe(true);
    expect(registry.findTool("automation_propose")?.effect).toBe("mutate");
    // The dotted form is NOT a key (the provider would never send it).
    expect(registry.hasTool(mintToolName("automation.propose"))).toBe(false);
  });

  test("registerTool leaves an already-qualified name unchanged (modulo sanitization)", () => {
    const registry = createAiToolRegistry();
    const { toolExtensionPoint: createTool } = createRegistryExtensionPoints({ registry });

    createTool({ plugin: definePluginMetadata({ pluginId: "different" }) }).register({ ...handAuthoredTool(), name: "automation.propose" });

    expect(registry.hasTool(mintToolName("automation_propose"))).toBe(true);
    expect(registry.hasTool(mintToolName("different_automation_propose"))).toBe(false);
  });

  // Belt-and-suspenders: every registered tool carries a VALID effect. The
  // permission-mode gating keys on it.
  test("every registered tool has a valid effect", () => {
    const registry = createAiToolRegistry();
    const { toolExtensionPoint: createTool } = createRegistryExtensionPoints({ registry });
    createTool({ plugin: definePluginMetadata({ pluginId: "automation" }) }).register(handAuthoredTool());
    for (const tool of registry.getTools()) {
      expect(AiToolEffectSchema.safeParse(tool.effect).success).toBe(true);
    }
  });
});

describe("createGuidanceExtensionPoint", () => {
  test("qualifies an unqualified section id with the contributing plugin", () => {
    const guidance = createGuidanceRegistry({ resolveName: (name) => name });
    const createPoint = createGuidanceExtensionPoint({ guidance });

    createPoint({ plugin: definePluginMetadata({ pluginId: "healthcheck" }) }).register({ id: "onboarding", title: "Onboarding", body: "text", tools: [] });

    expect(guidance.getSections().map((s) => s.id)).toEqual([
      "healthcheck.onboarding",
    ]);
  });
});
