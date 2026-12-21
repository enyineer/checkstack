import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import { mintToolName } from "@checkstack/common";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { createAiToolRegistry } from "./tool-registry";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";

function tool(overrides: Partial<RegisteredAiTool> = {}): RegisteredAiTool {
  return {
    name: "incident.list",
    title: "Test tool",
    description: "List incidents.",
    effect: "read",
    input: z.object({}),
    requiredAccessRules: [],
    execute: () => Promise.resolve({}),
    ...overrides,
  };
}

describe("createAiToolRegistry", () => {
  test("a duplicate tool throws naming both plugins", () => {
    const registry = createAiToolRegistry();
    registry.register(tool(), { owner: { pluginId: "a" } });
    expect(() => registry.register(tool(), { owner: { pluginId: "b" } })).toThrow(
      /'a'.*'b'/,
    );
  });

  test("uninstalling a plugin removes its tools and their aliases", () => {
    const registry = createAiToolRegistry();
    registry.register(tool({ name: "gone.thing" }), {
      owner: { pluginId: "gone-tools" },
      aliases: ["gone.alias"],
    });
    registry.register(tool({ name: "keep.thing" }), {
      owner: { pluginId: "keep-tools" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "gone-tools" });
    expect(registry.hasTool(mintToolName("gone_thing"))).toBe(false);
    expect(registry.resolveName("gone.alias")).toBeUndefined();
    expect(registry.hasTool(mintToolName("keep_thing"))).toBe(true);
  });

  test("unregister removes the tool and its aliases", () => {
    const registry = createAiToolRegistry();
    registry.register(tool({ name: "incident.list" }), {
      aliases: ["incident.listIncidents"],
    });
    expect(registry.resolveName("incident.listIncidents")).toBe(mintToolName("incident_list"));

    expect(registry.unregister(mintToolName("incident_list"))).toBe(true);
    expect(registry.hasTool(mintToolName("incident_list"))).toBe(false);
    expect(registry.resolveName("incident.listIncidents")).toBeUndefined();
    expect(registry.unregister(mintToolName("incident_list"))).toBe(false);
  });

  test("resolveName accepts dotted, provider-safe and aliased spellings", () => {
    const registry = createAiToolRegistry();
    registry.register(tool({ name: "incident.list" }), {
      aliases: ["incident.listIncidents"],
    });
    expect(registry.resolveName("incident.list")).toBe(mintToolName("incident_list"));
    expect(registry.resolveName("incident_list")).toBe(mintToolName("incident_list"));
    expect(registry.resolveName("incident.listIncidents")).toBe(mintToolName("incident_list"));
    expect(registry.resolveName("incident.nope")).toBeUndefined();
  });

  test("a real tool name outranks an alias spelled the same", () => {
    const registry = createAiToolRegistry();
    // Registered alias first, the real tool afterwards: order must not matter.
    registry.register(tool({ name: "logstream.listStreamDetails" }), {
      aliases: ["logstream.listStreams"],
    });
    registry.register(tool({ name: "logstream.listStreams" }));
    expect(registry.resolveName("logstream.listStreams")).toBe(
      mintToolName("logstream_listStreams"),
    );
    expect(registry.resolveName("logstream.listStreamDetails")).toBe(
      mintToolName("logstream_listStreamDetails"),
    );
  });

  test("addAlias adds a spelling for a tool but never over a real name", () => {
    const registry = createAiToolRegistry();
    registry.register(tool({ name: "automation.propose" }));
    registry.register(tool({ name: "automation.other" }));
    expect(
      registry.addAlias({ alias: "automation.createAutomation", target: "automation.propose" }),
    ).toBe(true);
    expect(registry.resolveName("automation.createAutomation")).toBe(
      mintToolName("automation_propose"),
    );
    expect(
      registry.addAlias({ alias: "automation.other", target: "automation.propose" }),
    ).toBe(false);
    expect(registry.addAlias({ alias: "x.y", target: "ghost.tool" })).toBe(false);
    registry.removeAlias("automation.createAutomation");
    expect(registry.resolveName("automation.createAutomation")).toBeUndefined();
  });

  test("finalizeDescriptions resolves placeholders and reports unresolved ones", () => {
    const registry = createAiToolRegistry();
    registry.register(tool({ name: "incident.list" }));
    registry.register(
      tool({
        name: "incident.get",
        description: "Get one incident. Ids come from {{tool:incident.list}} and {{tool:ghost.tool}}.",
      }),
    );

    const unresolved = registry.finalizeDescriptions();

    expect(unresolved).toEqual([
      { toolName: "incident_get", reference: "ghost.tool" },
    ]);
    expect(registry.findTool("incident_get")?.description).toBe(
      "Get one incident. Ids come from incident_list and {{tool:ghost.tool}}.",
    );
  });

  test("finalizeDescriptions re-resolves from the registered text after the tool set changes", () => {
    const registry = createAiToolRegistry();
    registry.register(
      tool({ name: "incident.get", description: "Ids: {{tool:incident.list}}." }),
    );
    expect(registry.finalizeDescriptions()).toHaveLength(1);

    registry.register(tool({ name: "incident.list" }));
    expect(registry.finalizeDescriptions()).toEqual([]);
    expect(registry.findTool("incident_get")?.description).toBe(
      "Ids: incident_list.",
    );
  });
});
