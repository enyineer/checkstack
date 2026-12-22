import { describe, expect, it } from "bun:test";
import type { PoolClient } from "pg";
import { runPluginMigrations } from "./run-plugin-migrations";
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

describe("adoption", () => {
  it("runs before the migrations, in the one place both loaders use", async () => {
    // Afterwards is too late: the migrations create the new, empty schema.
    const calls: string[] = [];
    const client = { query: async () => ({ rows: [] }), release: () => {} };
    await runPluginMigrations({
      // The fake answers every statement this test reaches.
      pool: { connect: async () => client as unknown as PoolClient },
      migrationsFolder: "/none",
      migrationsSchema: "plugin_x",
      migrationLock: {
        acquire: async () => void calls.push("lock"),
        release: async () => void calls.push("unlock"),
      },
      settleOwnership: async () => void calls.push("settle"),
      relocateLegacyObjects: async () => void calls.push("relocate"),
      inspect: async () => ({
        drift: { edited: [], skipped: [] },
        record: async () => {},
      }),
      buildIndexesOnline: async () => {},
      migrate: async () => void calls.push("migrate"),
    });
    expect(calls).toEqual(["lock", "settle", "relocate", "migrate", "unlock"]);
  });
});
