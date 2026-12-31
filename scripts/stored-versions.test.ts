/**
 * A rolling update leaves pods of the previous release reading what the new one
 * stored. They cannot read a version they do not know, and have turned that
 * into skipped checks and alerts with default settings.
 *
 * So a stored version that goes up, and a migration that rewrites stored JSON,
 * must say in `fixtures/stored-versions.json` how older pods cope: keep writing
 * the old form, or why it does no harm. `release` holds the versions of the
 * previous minor release; move it (and drop old notes) after releasing one.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import { rewritesStoredJson, storedVersionsOf } from "./stored-versions.logic";

const root = path.resolve(import.meta.dir, "..");
const note = z.string().min(30);
const fixture = z
  .object({
    versions: z.record(
      z.string(),
      z.object({
        release: z.array(z.number()),
        current: z.array(z.number()),
        olderPods: z.record(z.string(), note).optional(),
      }),
    ),
    migrations: z.record(z.string(), note),
  })
  .parse(JSON.parse(readFileSync(path.join(root, "scripts/fixtures/stored-versions.json"), "utf8")));

const filesOf = (pattern: string): string[] =>
  [...new Glob(pattern).scanSync({ cwd: root })].filter((file) => !/node_modules|\.test\.|generated|\.tsbuild/.test(file));
const read = (file: string): string => readFileSync(path.join(root, file), "utf8");

describe("stored versions", () => {
  test("are the ones the fixture names", () => {
    const found: Record<string, number[]> = {};
    for (const file of filesOf("{core,plugins}/*/src/**/*.{ts,tsx}")) {
      const versions = storedVersionsOf({ source: read(file) });
      // A first version of something new is read by no older pod: nothing to say.
      const isNew = !(file in fixture.versions) && versions.every((version) => version === 1);
      if (versions.length > 0 && !isNew) found[file] = versions;
    }
    const named = Object.fromEntries(Object.entries(fixture.versions).map(([file, { current }]) => [file, current]));
    expect(found).toEqual(named);
  });

  test("above the previous release say how older pods cope", () => {
    const missing = Object.entries(fixture.versions).flatMap(([file, { release, current, olderPods }]) => {
      const before = Math.max(1, ...release);
      const top = Math.max(...current);
      const raised = Array.from({ length: Math.max(0, top - before) }, (_, index) => before + index + 1);
      return raised.filter((version) => !olderPods?.[String(version)]).map((version) => `${file}: version ${version}`);
    });
    expect(missing).toEqual([]);
  });

  test("and so does every migration that rewrites stored JSON", () => {
    const missing = filesOf("{core,plugins}/*/drizzle/*.sql")
      .filter((file) => rewritesStoredJson({ sql: read(file) }))
      .filter((file) => !fixture.migrations[file]);
    expect(missing).toEqual([]);
  });

  test("notices a raised version and a rewrite", () => {
    expect(storedVersionsOf({ source: "new Versioned({\n  version: 3, // adds x\n})" })).toEqual([3]);
    expect(storedVersionsOf({ source: " *   version: 2,\nnew Versioned({ version: 1 })" })).toEqual([1]);
    expect(rewritesStoredJson({ sql: `UPDATE "t" SET "c" = jsonb_set("c", '{a}', '1');` })).toBe(true);
    expect(rewritesStoredJson({ sql: 'UPDATE "t" SET "n" = 1; -- ::jsonb' })).toBe(false);
  });
});
