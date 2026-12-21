import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: product copy is American English ("color", "canceled", "behavior").
 * Scans the string literals and JSX text of the packages listed in `SCOPES`
 * (extend the list as other areas are cleaned up). "cancelled" is also the
 * stored status value in places, so only the capitalized label "Cancelled" /
 * "Cancelling" and the other British words are flagged.
 */
const ROOT = join(import.meta.dir, "..");
const SCOPES = [
  "core/{triage,problems,navigation,incident,maintenance}-{frontend,common}/src/**/*.{ts,tsx}",
  "core/{triage,problems,navigation,incident,maintenance}-backend/src/**/*.ts",
];

export const BRITISH =
  /\b(colour\w*|behaviour\w*|favourite\w*|organis(?:e|es|ed|ing|ation|ations)|centre\w*|dialled|recognis(?:e|es|ed)|catalogue|customis\w+|initialis\w+|summaris(?:e|es|ed)|Cancelled|Cancelling)\b/;

/** The string literals and JSX text of a source file, with comments dropped. */
export function copyOf({ source }: { source: string }): string[] {
  const code = source.replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^\s*\/\/.*$/gm, "");
  const found: string[] = [];
  for (const match of code.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`|>([^<>{}\n]+)</g)) {
    found.push(match[1] ?? match[2] ?? match[3] ?? match[4] ?? "");
  }
  return found;
}

describe("American English in product copy", () => {
  test("no British spelling in the string literals of the scoped packages", async () => {
    const offenders: string[] = [];
    for (const pattern of SCOPES) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        for (const text of copyOf({ source: readFileSync(join(ROOT, file), "utf8") })) {
          const hit = BRITISH.exec(text);
          if (hit) offenders.push(`${file}: "${hit[0]}" in "${text.slice(0, 60)}"`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the matcher flags British copy and leaves American copy alone", () => {
    expect(copyOf({ source: 'const a = "Pick a colour";' }).some((t) => BRITISH.test(t))).toBe(true);
    expect(copyOf({ source: "<b>Cancelled</b>" }).some((t) => BRITISH.test(t))).toBe(true);
    expect(copyOf({ source: 'const a = "Pick a color"; // colour' }).some((t) => BRITISH.test(t))).toBe(false);
  });
});
