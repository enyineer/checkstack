import { describe, expect, it } from "bun:test";
import {
  EMPTY_QUERY_ENTITY_LIMIT,
  mergePaletteResults,
} from "./palette-results.logic";

const row = (id: string, type: string, route?: string) => ({ id, type, route });
const sources = {
  slot: [row("recent", "recent", "/systems/a")],
  pages: [row("page", "entity", "/incidents")],
  backend: [row("system", "entity", "/systems/b"), row("command", "command", "/automations")],
};
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("mergePaletteResults", () => {
  it("leads with Recent, then commands, then a few entities while the query is empty", () => {
    expect(ids(mergePaletteResults({ query: "", ...sources }))).toEqual([
      "recent",
      "page",
      "command",
      "system",
    ]);
    expect(ids(mergePaletteResults({ query: "   ", ...sources }))).toEqual([
      "recent",
      "page",
      "command",
      "system",
    ]);
  });

  it("does not list every system before a command on an empty query", () => {
    // Regression (UX critic M6): 22 systems came before any command.
    const systems = Array.from({ length: 22 }, (_, i) =>
      row(`s${i}`, "entity", `/systems/${i}`),
    );
    const merged = mergePaletteResults({
      query: "",
      slot: [],
      pages: [],
      backend: [...systems, row("command", "command", "/automations")],
    });
    expect(merged[0]?.id).toBe("command");
    expect(merged.filter((r) => r.type === "entity")).toHaveLength(
      EMPTY_QUERY_ENTITY_LIMIT,
    );
  });

  it("puts pages first once the user types", () => {
    expect(ids(mergePaletteResults({ query: "che", ...sources }))).toEqual([
      "page",
      "recent",
      "system",
      "command",
    ]);
  });

  it("lists one row per destination, the first source winning", () => {
    // Regression (UX critic M6): "Theme" appeared under Pages, Settings and a
    // plugin's command.
    const merged = mergePaletteResults({
      query: "theme",
      slot: [],
      pages: [row("page:theme", "entity", "/settings/theme")],
      backend: [
        row("settings.theme", "setting", "/settings/theme"),
        row("theme.open", "command", "/settings/theme"),
        row("other", "command", undefined),
      ],
    });
    expect(ids(merged)).toEqual(["page:theme", "other"]);
  });
});
