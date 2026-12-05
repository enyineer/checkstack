import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { createAiToolRegistry } from "./tool-registry";
import type { RegisteredAiTool } from "./tool-registry";

function tool(overrides: Partial<RegisteredAiTool> = {}): RegisteredAiTool {
  return {
    name: "incident.list",
    description: "List incidents.",
    effect: "read",
    input: z.object({}),
    requiredAccessRules: [],
    execute: () => Promise.resolve({}),
    ...overrides,
  };
}

describe("createAiToolRegistry", () => {
  test("unregister removes the tool and its aliases", () => {
    const registry = createAiToolRegistry();
    registry.register(tool({ name: "incident.list" }), {
      aliases: ["incident.listIncidents"],
    });
    expect(registry.resolveName("incident.listIncidents")).toBe("incident_list");

    expect(registry.unregister("incident_list")).toBe(true);
    expect(registry.hasTool("incident_list")).toBe(false);
    expect(registry.resolveName("incident.listIncidents")).toBeUndefined();
    expect(registry.unregister("incident_list")).toBe(false);
  });

  test("resolveName accepts dotted, provider-safe and aliased spellings", () => {
    const registry = createAiToolRegistry();
    registry.register(tool({ name: "incident.list" }), {
      aliases: ["incident.listIncidents"],
    });
    expect(registry.resolveName("incident.list")).toBe("incident_list");
    expect(registry.resolveName("incident_list")).toBe("incident_list");
    expect(registry.resolveName("incident.listIncidents")).toBe("incident_list");
    expect(registry.resolveName("incident.nope")).toBeUndefined();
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
    expect(registry.getTool("incident_get")?.description).toBe(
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
    expect(registry.getTool("incident_get")?.description).toBe(
      "Ids: incident_list.",
    );
  });
});
