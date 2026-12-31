import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { describeMcpTool } from "./tool-descriptor";

function tool({ title }: { title: string }): RegisteredAiTool {
  return {
    id: "catalog_listSystems",
    label: title,
    description: "List the systems.",
    effect: "read",
    input: z.object({}),
    requiredAccessRules: [],
    execute: async () => ({}),
  };
}

describe("describeMcpTool", () => {
  test("advertises the plugin-supplied title, never one derived from the id", () => {
    const descriptor = describeMcpTool({ tool: tool({ title: "List systems" }) });
    expect(descriptor.title).toBe("List systems");
    expect(descriptor.annotations.title).toBe("List systems");
  });
});
