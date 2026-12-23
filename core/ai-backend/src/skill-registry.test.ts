import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import { describe, expect, it } from "bun:test";
import { defineMessages, type PluginMetadata } from "@checkstack/common";
import type { AiSkillDefinitionInput } from "@checkstack/ai-common";
import { createAiSkillRegistry } from "./skill-registry";

const plugin = { pluginId: "demo" } as PluginMetadata;

function def(over: Partial<AiSkillDefinitionInput> = {}): AiSkillDefinitionInput {
  return {
    id: "summarize",
    name: "Summarize",
    description: "A demo skill",
    targets: ["chat"],
    systemPrompt: "Be concise.",
    ...over,
  };
}

describe("createAiSkillRegistry", () => {
  it("qualifies the id and stamps source=builtin + pluginId", () => {
    const registry = createAiSkillRegistry();
    registry.register({ skill: def(), plugin });
    const [skill] = registry.list();
    expect(skill.id).toBe("demo.summarize");
    expect(skill.source).toBe("builtin");
    expect(skill.pluginId).toBe("demo");
  });

  it("throws on a duplicate qualified id", () => {
    const registry = createAiSkillRegistry();
    registry.register({ skill: def(), plugin });
    expect(() => registry.register({ skill: def(), plugin })).toThrow(/Duplicate ai.skill/);
  });

  it("drops an uninstalled plugin's skills and keeps the others", () => {
    const registry = createAiSkillRegistry();
    registry.register({ skill: def(), plugin: { pluginId: "skill-gone" } });
    registry.register({ skill: def(), plugin: { pluginId: "skill-keep" } });
    unregisterAllRegistriesByOwner({ pluginId: "skill-gone" });
    expect(registry.list().map((skill) => skill.id)).toEqual([
      "skill-keep.summarize",
    ]);
  });

  it("rejects a structurally invalid skill at registration", () => {
    const registry = createAiSkillRegistry();
    // No targets -> schema requires at least one.
    expect(() => registry.register({ skill: def({ targets: [] }), plugin })).toThrow();
  });

  it("rejects a dotted id in another plugin's namespace (no squatting)", () => {
    const registry = createAiSkillRegistry();
    expect(() =>
      registry.register({ skill: def({ id: "ai.incident-commander" }), plugin }),
    ).toThrow(/namespace of plugin 'ai'/);
  });

  it("accepts a dotted id inside the plugin's own namespace", () => {
    const registry = createAiSkillRegistry();
    registry.register({ skill: def({ id: "demo.summarize" }), plugin });
    expect(registry.list()[0].id).toBe("demo.summarize");
  });

  it("resolves translatable name and description to plain strings and keeps the version", () => {
    const registry = createAiSkillRegistry();
    const ref = defineMessages({
      plugin: { pluginId: "demo" },
      messages: { name: "Summarize" },
    });
    registry.register({
      skill: def({ name: ref.name, version: 3 }),
      plugin,
    });
    const [skill] = registry.list();
    expect(skill.name).toBe("Summarize");
    expect(skill.version).toBe(3);
  });

  it("accepts a surface beyond chat and ai_analyze and more than two targets", () => {
    const registry = createAiSkillRegistry();
    registry.register({
      skill: def({ targets: ["chat", "ai_analyze", "voice"] }),
      plugin,
    });
    expect(registry.list()[0].targets).toEqual(["chat", "ai_analyze", "voice"]);
  });
});
