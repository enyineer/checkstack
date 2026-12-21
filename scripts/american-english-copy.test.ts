import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { britishIn, copyOf } from "./american-english.logic";

/**
 * Guard: product copy is American English ("color", "canceled", "behavior").
 * ONE repo-wide guard: it scans the string literals and JSX text of every
 * workspace package's source (core, plugins, scripts) and flags British
 * spellings in PROSE (a string with whitespace). Single-token strings are
 * identifiers or stored enum values ("cancelled" is a persisted status) and
 * are never flagged, and neither are comments. Capitalized "Cancelled" is
 * flagged even alone because that is the display label.
 *
 * Exemptions live in `ALLOWED` below; keep it short and say why.
 */
const ROOT = join(import.meta.dir, "..");
const GLOBS = ["core/**/src/**/*.{ts,tsx}", "plugins/**/src/**/*.{ts,tsx}", "scripts/*.ts"];

/**
 * Prose strings that legitimately contain a British spelling. Keys are
 * `file::substring`; the substring must appear in the offending string.
 */
const ALLOWED: ReadonlyArray<{ file: string; contains: string; why: string }> = [
  {
    file: "core/automation-common/src/rpc-contract.ts",
    contains: "success, failed, cancelled or skipped",
    why: "lists the stored run status values",
  },
  {
    file: "core/maintenance-backend/src/automation-templates.ts",
    contains: "status == 'cancelled'",
    why: "an expression compared against the stored maintenance status",
  },
  {
    file: "core/maintenance-backend/src/automations.ts",
    contains: "and cancelled calls",
    why: "names the stored maintenance status value to set",
  },
];

describe("American English in product copy", () => {
  test("no British spelling in the user-facing strings of any package", async () => {
    const offenders: string[] = [];
    for (const pattern of GLOBS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/node_modules|american-english|\/generated\/|\.(?:test|stories)\.tsx?$/.test(file)) continue;
        for (const text of copyOf({ source: readFileSync(join(ROOT, file), "utf8") })) {
          const word = britishIn({ text });
          if (!word) continue;
          if (ALLOWED.some((a) => a.file === file && text.includes(a.contains))) continue;
          offenders.push(`${file}: "${word}" in "${text.slice(0, 70)}"`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the matcher flags British prose and leaves American copy and identifiers alone", () => {
    const flagged = (source: string) => copyOf({ source }).some((text) => britishIn({ text }));
    expect(flagged('const a = "Pick a colour";')).toBe(true);
    expect(flagged("<b>Cancelled</b>")).toBe(true);
    expect(flagged('const a = "The run was cancelled early";')).toBe(true);
    expect(flagged('const a = "cancelled";')).toBe(false);
    expect(flagged('const a = "Pick a color"; // colour')).toBe(false);
    expect(flagged('const a = "A realistic, optimistic plan";')).toBe(false);
  });
});
