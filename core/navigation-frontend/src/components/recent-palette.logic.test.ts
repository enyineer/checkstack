import { describe, expect, it } from "bun:test";
import { recentPaletteResults } from "./recent-palette.logic";

const item = (key: string, label: string, minutes: number) => ({
  key,
  label,
  visitedAt: new Date(Date.UTC(2026, 0, 1, 0, minutes)),
});

const hrefOf = (entry: { key: string }) =>
  entry.key === "orphan" ? undefined : `/${entry.key}`;

describe("recentPaletteResults", () => {
  const items = [
    item("old", "Billing API", 1),
    item("new", "Checkout API", 3),
    item("orphan", "Gone page", 2),
    item("mid", "Search service", 2),
  ];

  it("lists the newest first and skips items no route opens", () => {
    const results = recentPaletteResults({ items, hrefOf, query: "" });
    expect(results.map((r) => r.title)).toEqual([
      "Checkout API",
      "Search service",
      "Billing API",
    ]);
    expect(results[0]).toMatchObject({
      id: "recent:new",
      category: "Recent",
      route: "/new",
    });
  });

  it("filters by the typed text, case-insensitively", () => {
    const results = recentPaletteResults({ items, hrefOf, query: " api " });
    expect(results.map((r) => r.title)).toEqual(["Checkout API", "Billing API"]);
  });

  it("caps the list", () => {
    const results = recentPaletteResults({ items, hrefOf, query: "", limit: 1 });
    expect(results).toHaveLength(1);
  });
});
