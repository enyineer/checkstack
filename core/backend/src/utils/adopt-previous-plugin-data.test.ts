import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "bun:test";
import { planAdoption, type PluginDataState } from "./adopt-previous-plugin-data";

const NONE: PluginDataState = { schemaExists: false, hasRows: false };
const EMPTY: PluginDataState = { schemaExists: true, hasRows: false };
const DATA: PluginDataState = { schemaExists: true, hasRows: true };

describe("which data a renamed plugin continues with", () => {
  const plan = (current: PluginDataState, ...previous: PluginDataState[]) =>
    planAdoption({
      current,
      previous: previous.map((state, index) => ({ ...state, pluginId: `old-${index}` })),
    });

  it("takes nothing over on a fresh install", () => {
    expect(plan(NONE, NONE)).toEqual({ adopt: undefined, setAsideCurrent: false, conflicts: [] });
    expect(plan(DATA, NONE)).toEqual({ adopt: undefined, setAsideCurrent: false, conflicts: [] });
  });

  it("takes the old schema over on an upgrade, also an empty one with its history", () => {
    expect(plan(NONE, DATA).adopt).toBe("old-0");
    expect(plan(NONE, EMPTY).adopt).toBe("old-0");
  });

  it("replaces the empty schema a broken release created", () => {
    expect(plan(EMPTY, DATA)).toEqual({ adopt: "old-0", setAsideCurrent: true, conflicts: [] });
    expect(plan(EMPTY, EMPTY)).toEqual({ adopt: undefined, setAsideCurrent: false, conflicts: [] });
  });

  it("changes nothing when both hold data", () => {
    expect(plan(DATA, DATA)).toEqual({
      adopt: undefined,
      setAsideCurrent: false,
      conflicts: ["old-0"],
    });
  });

  it("takes the most recent of several previous ids and reports the others", () => {
    expect(plan(NONE, DATA, DATA)).toEqual({
      adopt: "old-1",
      setAsideCurrent: false,
      conflicts: ["old-0"],
    });
  });
});

describe("both loaders", () => {
  for (const file of ["plugin-manager.ts", "plugin-manager/plugin-loader.ts"]) {
    it(`${file} adopts the old data BEFORE it runs the migrations`, () => {
      // Afterwards is too late: the migrations create the new, empty schema.
      const source = readFileSync(resolve(import.meta.dir, "..", file), "utf8");
      const adopt = source.indexOf("await adoptPreviousPluginData(");
      expect(adopt).toBeGreaterThan(-1);
      expect(adopt).toBeLessThan(source.indexOf("await runPluginMigrations("));
    });
  }
});
