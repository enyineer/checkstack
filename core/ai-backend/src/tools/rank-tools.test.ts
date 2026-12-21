import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { rankTools, tokenizeForToolSearch } from "./rank-tools";

function tool(name: string, description: string): RegisteredAiTool {
  return {
    name,
    title: "Test tool",
    description,
    effect: "read",
    input: z.object({}),
    requiredAccessRules: [],
    execute: () => Promise.resolve({}),
  };
}

const catalog = [
  tool("incident_list", "List incidents, optionally filtered by status."),
  tool("incident_resolve", "Resolve an open incident with a resolution note."),
  tool("catalog_listSystems", "List the systems in the catalog."),
  tool("maintenance_schedule", "Schedule a maintenance window for systems."),
];

describe("tokenizeForToolSearch", () => {
  test("splits camelCase and separators and folds plurals", () => {
    expect(tokenizeForToolSearch("catalog_listSystems")).toEqual([
      "catalog",
      "list",
      "system",
    ]);
  });
});

describe("rankTools", () => {
  test("ranks a name match above a description-only match", () => {
    const hits = rankTools({ tools: catalog, query: "resolve incident", limit: 5 });
    expect(hits[0]?.tool.name).toBe("incident_resolve");
  });

  test("matches plural query terms against singular names", () => {
    const hits = rankTools({ tools: catalog, query: "systems", limit: 5 });
    expect(hits.map((h) => h.tool.name)).toContain("catalog_listSystems");
    expect(hits[0]?.tool.name).toBe("catalog_listSystems");
  });

  test("the plugin segment counts as a match", () => {
    const hits = rankTools({ tools: catalog, query: "maintenance", limit: 5 });
    expect(hits[0]?.tool.name).toBe("maintenance_schedule");
  });

  test("returns only matching tools, capped at limit", () => {
    expect(rankTools({ tools: catalog, query: "incident", limit: 1 })).toHaveLength(1);
    expect(rankTools({ tools: catalog, query: "zzzz", limit: 5 })).toEqual([]);
  });

  test("an empty query matches nothing and ties are stable", () => {
    expect(rankTools({ tools: catalog, query: "  ", limit: 5 })).toEqual([]);
    const a = rankTools({ tools: catalog, query: "list", limit: 5 });
    const b = rankTools({ tools: [...catalog].reverse(), query: "list", limit: 5 });
    expect(a.map((h) => h.tool.name)).toEqual(b.map((h) => h.tool.name));
  });
});
