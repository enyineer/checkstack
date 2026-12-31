import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { AuthUser } from "@checkstack/backend-api";
import type { AiTransport } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { createAiToolRegistry } from "../tool-registry";
import { createAiToolResolver } from "../resolver";
import { createFindToolsTool, FIND_TOOLS_TOOL_NAME } from "./find-tools";

function tool(
  name: string,
  description: string,
  extra: Partial<RegisteredAiTool> = {},
): RegisteredAiTool {
  return {
    id: name,
    label: "Test tool",
    description,
    effect: "read",
    input: z.object({}),
    requiredAccessRules: [],
    execute: () => Promise.resolve({}),
    ...extra,
  };
}

const principal: AuthUser = { type: "user", id: "u1", accessRules: ["a.read"] };

function setup() {
  const registry = createAiToolRegistry();
  registry.register(tool("incident.list", "List incidents.", { requiredAccessRules: ["a.read"] }));
  registry.register(
    tool("incident.resolve", "Resolve an incident.", {
      effect: "mutate",
      requiredAccessRules: ["a.read"],
    }),
  );
  registry.register(
    tool("slo.delete", "Delete an SLO.", {
      effect: "destructive",
      requiredAccessRules: ["slo.manage"],
    }),
  );
  registry.register(
    tool("ai.askOperator", "Ask the operator to resolve a choice.", {
      transports: ["chat"],
      requiredAccessRules: ["a.read"],
    }),
  );
  const resolver = createAiToolResolver({ registry });
  const calls: Array<{ transport?: AiTransport }> = [];
  const find = createFindToolsTool({
    getCandidates: ({ principal: p, transport }) => {
      calls.push({ transport });
      return resolver.resolveTools(p, { transport });
    },
  });
  registry.register({ ...find, id: "ai.findTools" } as RegisteredAiTool);
  return { find, calls };
}

describe("ai.findTools", () => {
  test("is a core read tool", () => {
    const { find } = setup();
    expect(find.core).toBe(true);
    expect(find.effect).toBe("read");
  });

  test("ranks the principal's tools and reports name, description and effect", async () => {
    const { find } = setup();
    const result = await find.execute({
      input: { query: "resolve incident", limit: 10 },
      principal,
      rpcClient: {} as never,
      transport: "chat",
    });
    expect(result.tools[0]).toEqual({
      name: "incident_resolve",
      description: "Resolve an incident.",
      effect: "mutate",
    });
  });

  test("never discovers a tool the principal may not call", async () => {
    const { find } = setup();
    const result = await find.execute({
      input: { query: "delete slo", limit: 10 },
      principal,
      rpcClient: {} as never,
      transport: "chat",
    });
    expect(result.tools.map((t) => t.name)).not.toContain("slo_delete");
  });

  test("respects the calling transport", async () => {
    const { find, calls } = setup();
    const mcp = await find.execute({
      input: { query: "ask operator", limit: 10 },
      principal,
      rpcClient: {} as never,
      transport: "mcp",
    });
    expect(mcp.tools.map((t) => t.name)).not.toContain("ai_askOperator");
    expect(calls[0]?.transport).toBe("mcp");
  });

  test("does not return itself and explains an empty result", async () => {
    const { find } = setup();
    const result = await find.execute({
      input: { query: "find tools", limit: 10 },
      principal,
      rpcClient: {} as never,
      transport: "chat",
    });
    expect(result.tools.map((t) => t.name)).not.toContain(FIND_TOOLS_TOOL_NAME);
    expect(result.note).toContain("No tool matched");
  });
});
