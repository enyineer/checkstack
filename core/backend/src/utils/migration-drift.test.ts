import { describe, expect, it } from "bun:test";
import { findMigrationDrift } from "./migration-drift";

const files = [
  { tag: "0000_init", when: 100, digest: "a" },
  { tag: "0001_add", when: 200, digest: "b" },
  { tag: "0002_more", when: 300, digest: "c" },
];

describe("findMigrationDrift", () => {
  it("reports nothing for a database at an older version of the same files", () => {
    expect(
      findMigrationDrift({
        files,
        applied: new Set([100]),
        recorded: new Map([[100, "a"]]),
      }),
    ).toEqual({ edited: [], skipped: [] });
  });

  it("reports a migration edited after it ran", () => {
    expect(
      findMigrationDrift({
        files,
        applied: new Set([100, 200, 300]),
        recorded: new Map([
          [100, "before the edit"],
          [200, "b"],
        ]),
      }),
    ).toEqual({ edited: ["0000_init"], skipped: [] });
  });

  it("reports a migration that Drizzle will never run", () => {
    expect(
      findMigrationDrift({
        files,
        applied: new Set([100, 300]),
        recorded: new Map(),
      }),
    ).toEqual({ edited: [], skipped: ["0001_add"] });
  });
});
