import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: `countLabel({ count, singular })` already renders "N <noun>", so a
 * literal noun after it ("N series series") repeats it. The metric browser
 * shipped exactly that; the count helper is the only place the noun goes.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.tsx", "plugins/*/src/**/*.tsx"];

/** `countLabel({ ... singular: "x" ... })}` followed by the word x (or its plural). */
const REPEATED_NOUN =
  /countLabel\(\{[^}]*?(?:singular|plural):\s*"([a-z]+)"[^}]*\}\)\}\s+\1\b/g;

/** The repeated nouns in one source file. */
export function findRepeatedCountNouns({
  source,
}: {
  source: string;
}): string[] {
  return [...source.matchAll(REPEATED_NOUN)].map((match) => match[1] ?? "");
}

describe("findRepeatedCountNouns", () => {
  test("flags the noun written again after the count label", () => {
    expect(
      findRepeatedCountNouns({
        source: `{countLabel({ count: n, singular: "series", plural: "series" })} series · last seen`,
      }),
    ).toEqual(["series"]);
  });
  test("does not flag a different following word", () => {
    expect(
      findRepeatedCountNouns({
        source: `{countLabel({ count: n, singular: "series" })} in total`,
      }),
    ).toEqual([]);
  });
});

describe("count labels", () => {
  test("no countLabel is followed by its own noun", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
        const found = findRepeatedCountNouns({
          source: readFileSync(join(ROOT, file), "utf8"),
        });
        for (const noun of found) offenders.push(`${file}: "${noun} ${noun}"`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
