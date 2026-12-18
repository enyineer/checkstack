import { describe, expect, it } from "bun:test";
import type { FilterAccessibleIds } from "@checkstack/command-backend-api";
import { searchCatalogSystems } from "./system-search";

const systems = [
  { id: "s-public", name: "Public API", description: null },
  { id: "s-private", name: "Private API", description: "team only" },
  { id: "s-other", name: "Database", description: null },
];

const allowing =
  (allowed: string[]): FilterAccessibleIds =>
  async ({ ids }) =>
    new Set(ids.filter((id) => allowed.includes(id)));

describe("searchCatalogSystems", () => {
  it("returns only systems the caller may read", async () => {
    const results = await searchCatalogSystems({
      systems,
      query: "api",
      filterAccessibleIds: allowing(["s-public"]),
    });
    expect(results.map((r) => r.id)).toEqual(["s-public"]);
  });

  it("returns nothing to a caller who may read nothing (e.g. anonymous without the public rule)", async () => {
    const results = await searchCatalogSystems({
      systems,
      query: "",
      filterAccessibleIds: allowing([]),
    });
    expect(results).toEqual([]);
  });

  it("checks the catalog system read rule", async () => {
    let seen: { pluginId: string; ruleId: string } | undefined;
    await searchCatalogSystems({
      systems,
      query: "",
      filterAccessibleIds: async ({ pluginMetadata, rule, ids }) => {
        seen = { pluginId: pluginMetadata.pluginId, ruleId: rule.qualifiedId };
        return new Set(ids);
      },
    });
    expect(seen).toEqual({ pluginId: "catalog", ruleId: "catalog.system.read" });
  });

  it("keeps matching and mapping for readable systems", async () => {
    const results = await searchCatalogSystems({
      systems,
      query: "team",
      filterAccessibleIds: allowing(["s-public", "s-private", "s-other"]),
    });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      id: "s-private",
      type: "entity",
      title: "Private API",
      category: "Systems",
    });
  });
});
