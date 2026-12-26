import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { AuthUser } from "@checkstack/backend-api";
import { type RegisteredAiTool } from "@checkstack/ai-backend-api";
import { createAiToolRegistry } from "./tool-registry";
import { createAiToolResolver } from "./resolver";

function tool(name: string, extra: Partial<RegisteredAiTool> = {}): RegisteredAiTool {
  return {
    id: name,
    label: "Test tool",
    description: name,
    effect: "read",
    input: z.object({}),
    requiredAccessRules: [],
    execute: () => Promise.resolve({}),
    ...extra,
  };
}

const principal: AuthUser = { type: "user", id: "u1", accessRules: [] };

describe("resolver transport filtering", () => {
  test("a transport-restricted tool is hidden and refused on other transports", () => {
    const registry = createAiToolRegistry();
    registry.register(tool("ai_askOperator", { transports: ["chat"] }));
    registry.register(tool("incident_list"));
    const resolver = createAiToolResolver({ registry });

    expect(
      resolver.resolveTools(principal, { transport: "chat" }).map((t) => t.id),
    ).toEqual(["ai_askOperator", "incident_list"]);
    expect(
      resolver.resolveTools(principal, { transport: "mcp" }).map((t) => t.id),
    ).toEqual(["incident_list"]);
    // No transport given: no transport filtering (introspection / admin views).
    expect(resolver.resolveTools(principal)).toHaveLength(2);

    const askOperator = registry.findTool("ai_askOperator") as RegisteredAiTool;
    expect(
      resolver.isAllowed({ principal, tool: askOperator, transport: "mcp" }),
    ).toBe(false);
    expect(
      resolver.isAllowed({ principal, tool: askOperator, transport: "chat" }),
    ).toBe(true);
  });
});
