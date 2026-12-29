import { describe, expect, it } from "bun:test";
import type { FilterAccessibleIds } from "@checkstack/command-backend-api";
import {
  searchCatalogSystems,
  type ReadSystemMatches,
  type SystemSearchRow,
} from "./system-search";

const systems = [
  { id: "s-public", name: "Public API", description: null },
  { id: "s-private", name: "Private API", description: "team only" },
  { id: "s-other", name: "Database", description: null },
];

/** What the database read does, over a fixed list. */
const readerOf =
  (rows: SystemSearchRow[]): ReadSystemMatches =>
  async ({ query, limit, offset }) =>
    rows
      .filter((row) =>
        `${row.name}\n${row.description ?? ""}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      )
      .slice(offset, offset + limit);

const contextOf = (filterAccessibleIds: FilterAccessibleIds) => ({
  filterAccessibleIds,
  limit: 20,
  signal: new AbortController().signal,
});

const allowing =
  (allowed: string[]): FilterAccessibleIds =>
  async ({ ids }) =>
    new Set(ids.filter((id) => allowed.includes(id)));

describe("searchCatalogSystems", () => {
  it("returns only systems the caller may read", async () => {
    const results = await searchCatalogSystems({
      readMatches: readerOf(systems),
      query: "api",
      context: contextOf(allowing(["s-public"])),
    });
    expect(results.map((r) => r.id)).toEqual(["s-public"]);
  });

  it("returns nothing to a caller who may read nothing (e.g. anonymous without the public rule)", async () => {
    const results = await searchCatalogSystems({
      readMatches: readerOf(systems),
      query: "",
      context: contextOf(allowing([])),
    });
    expect(results).toEqual([]);
  });

  it("checks the catalog system read rule", async () => {
    let seen: { pluginId: string; ruleId: string } | undefined;
    await searchCatalogSystems({
      readMatches: readerOf(systems),
      query: "",
      context: contextOf(async ({ pluginMetadata, rule, ids }) => {
        seen = { pluginId: pluginMetadata.pluginId, ruleId: rule.qualifiedId };
        return new Set(ids);
      }),
    });
    expect(seen).toEqual({ pluginId: "catalog", ruleId: "catalog.system.read" });
  });

  it("keeps matching and mapping for readable systems", async () => {
    const results = await searchCatalogSystems({
      readMatches: readerOf(systems),
      query: "team",
      context: contextOf(allowing(["s-public", "s-private", "s-other"])),
    });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      id: "s-private",
      type: "entity",
      title: "Private API",
      category: "Systems",
    });
  });

  it("finds systems in a large catalog, past matches the caller cannot read", async () => {
    const many = Array.from({ length: 1200 }, (_, i) => ({
      id: `s-${i}`,
      name: `prod-${String(i).padStart(4, "0")}`,
      description: null,
    }));
    const asked: number[] = [];
    const results = await searchCatalogSystems({
      readMatches: readerOf(many),
      query: "prod",
      context: contextOf(async ({ ids }) => {
        asked.push(ids.length);
        return new Set(ids.filter((id) => Number(id.slice(2)) >= 700));
      }),
    });
    expect(results).toHaveLength(20);
    expect(results[0]?.id).toBe("s-700");
    expect(Math.max(...asked)).toBeLessThanOrEqual(500);
  });

  it("stops when the search was given up", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      searchCatalogSystems({
        readMatches: readerOf(systems),
        query: "",
        context: { ...contextOf(allowing([])), signal: controller.signal },
      }),
    ).rejects.toThrow();
  });
});
