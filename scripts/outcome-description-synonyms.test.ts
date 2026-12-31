/**
 * Guard (UX critic M9): an automation outcome's description is read by people
 * in the editor, so search synonyms ("(declared, opened, reported)") go in
 * `keywords`, never into the description in brackets. Field names written for
 * code ("Turn on includeDegraded") do not belong there either.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

const outcomeFiles = ["core", "plugins"].flatMap((top) =>
  readdirSync(path.join(ROOT, top))
    .map((name) => path.join(ROOT, top, name, "src", "automation-outcomes.ts"))
    .filter((file) => existsSync(file)),
);

/** A bracketed, comma-separated list of lowercase words inside a string. */
const SYNONYM_LIST = /"[^"\n]*\([a-z][^)"\n]*,[^)"\n]*\)[^"\n]*"/;
/** A camelCase identifier inside a sentence. */
const CODE_NAME = /"(?:Fires|Condition)[^"\n]*\b[a-z]+[A-Z][a-zA-Z]*\b[^"\n]*"/;

describe("outcome descriptions", () => {
  it("finds the outcome files", () => {
    expect(outcomeFiles.length).toBeGreaterThan(3);
  });

  it("keeps synonyms and code names out of the visible description", () => {
    const offenders = outcomeFiles.flatMap((file) => {
      const source = readFileSync(file, "utf8");
      const found: string[] = [];
      if (SYNONYM_LIST.test(source)) found.push(`${path.relative(ROOT, file)}: move bracketed synonyms to keywords`);
      if (CODE_NAME.test(source)) found.push(`${path.relative(ROOT, file)}: no field names in a description`);
      return found;
    });
    expect(offenders).toEqual([]);
  });
});
