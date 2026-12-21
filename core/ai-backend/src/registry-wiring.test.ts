import { mintToolName, testPluginMetadata } from "@checkstack/common";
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
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";

function handAuthoredTool(): RegisteredAiTool {
  return {
    // Unqualified name - the extension point must qualify it with the plugin id.
    name: "propose",
    title: "Test tool",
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

    createTool({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "automation" })) }).register({ tool: handAuthoredTool() });

    // Qualified to `automation.propose`, then normalized to the provider-safe
    // name set (the "." the provider rejects becomes "_").
    expect(registry.hasTool(mintToolName("automation_propose"))).toBe(true);
    expect(registry.findTool("automation_propose")?.effect).toBe("mutate");
    // The dotted form is NOT a key (the provider would never send it).
    expect(registry.hasTool(mintToolName("automation.propose"))).toBe(false);
  });

  test("registerTool leaves an already-qualified name in the plugin's own namespace unchanged", () => {
    const registry = createAiToolRegistry();
    const { toolExtensionPoint: createTool } = createRegistryExtensionPoints({ registry });

    createTool({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "automation" })) }).register({
      tool: { ...handAuthoredTool(), name: "automation.propose" },
    });

    expect(registry.hasTool(mintToolName("automation_propose"))).toBe(true);
    expect(registry.hasTool(mintToolName("automation_automation_propose"))).toBe(false);
  });

  test("registerTool rejects a tool named inside another plugin's namespace", () => {
    const registry = createAiToolRegistry();
    const { toolExtensionPoint: createTool } = createRegistryExtensionPoints({ registry });

    expect(() =>
      createTool({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "rogue" })) }).register({
        tool: { ...handAuthoredTool(), name: "healthcheck.propose" },
      }),
    ).toThrow(/namespace of plugin 'healthcheck'/);
    expect(registry.getTools()).toHaveLength(0);
  });

  test("registerTool keeps a renamed tool resolvable through its aliases", () => {
    const registry = createAiToolRegistry();
    const { toolExtensionPoint: createTool } = createRegistryExtensionPoints({ registry });

    createTool({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "automation" })) }).register({
      tool: handAuthoredTool(),
      aliases: ["automation.draft"],
    });

    expect(registry.resolveName("automation.draft")).toBe(mintToolName("automation_propose"));
  });

  test("registerTool throws when two plugins claim one tool name, naming both", () => {
    const registry = createAiToolRegistry();
    const { toolExtensionPoint: createTool } = createRegistryExtensionPoints({ registry });
    createTool({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "automation" })) }).register({ tool: handAuthoredTool() });
    expect(() =>
      createTool({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "automation" })) }).register({ tool: handAuthoredTool() }),
    ).toThrow(/automation/);
  });

  // Belt-and-suspenders: every registered tool carries a VALID effect. The
  // permission-mode gating keys on it.
  test("every registered tool has a valid effect", () => {
    const registry = createAiToolRegistry();
    const { toolExtensionPoint: createTool } = createRegistryExtensionPoints({ registry });
    createTool({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "automation" })) }).register({ tool: handAuthoredTool() });
    for (const tool of registry.getTools()) {
      expect(AiToolEffectSchema.safeParse(tool.effect).success).toBe(true);
    }
  });
});

describe("createGuidanceExtensionPoint", () => {
  test("qualifies an unqualified section id with the contributing plugin", () => {
    const guidance = createGuidanceRegistry({ resolveName: (name) => name });
    const createPoint = createGuidanceExtensionPoint({ guidance });

    createPoint({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "healthcheck" })) }).register({ id: "onboarding", title: "Onboarding", body: "text", tools: [] });

    expect(guidance.getSections().map((s) => s.id)).toEqual([
      "healthcheck.onboarding",
    ]);
  });

  test("rejects a section id inside another plugin's namespace", () => {
    const guidance = createGuidanceRegistry({ resolveName: (name) => name });
    const createPoint = createGuidanceExtensionPoint({ guidance });
    expect(() =>
      createPoint({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "rogue" })) }).register({
        id: "healthcheck.onboarding",
        title: "Onboarding",
        body: "text",
        tools: [],
      }),
    ).toThrow(/namespace of plugin 'healthcheck'/);
  });

  test("orders sections by `order` then id and resolves a translatable title", () => {
    const guidance = createGuidanceRegistry({ resolveName: (name) => name });
    const createPoint = createGuidanceExtensionPoint({ guidance });
    const point = createPoint({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "demo" })) });
    point.register({ id: "z-first", title: "Z", body: "z", tools: ["t"], order: 1 });
    point.register({ id: "a-last", title: "A", body: "a", tools: ["t"] });
    expect(guidance.getSections().map((s) => s.id)).toEqual([
      "demo.z-first",
      "demo.a-last",
    ]);
    const built = guidance.buildGuidanceSections({ principalTools: [{ name: "t" }] });
    expect(built.map((s) => s.title)).toEqual(["Z", "A"]);
  });
});
