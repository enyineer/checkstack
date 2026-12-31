import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: never COMPARE a column with SQL `now()` (or `current_timestamp`)
 * inside a raw `sql` template.
 *
 * Most columns here are `timestamp` WITHOUT time zone, holding UTC (drizzle
 * writes `Date.toISOString()` and reads the string back as UTC). SQL `now()` is
 * a `timestamptz`: comparing the two converts `now()` to the SESSION time zone,
 * so on a server that is not on UTC "expired" is off by the zone offset (1-2 h
 * in Berlin). The speech library's download lease did exactly that, and two
 * pods downloaded the same 480 MB model. Bind a `Date` through the column
 * (`lt(col, new Date())`, `gt(...)`) instead: drizzle sends its ISO string.
 *
 * Assigning `now()` (`SET updated_at = now()`) is not a comparison and is
 * allowed; migrations are not scanned.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"];
const SQL_TEMPLATE = /sql(?:<[^>]*>)?`([^`]*)`/g;
const NOW = String.raw`(?:\bnow\s*\(\s*\)|\bcurrent_timestamp\b|\blocaltimestamp\b)`;
/** `x < now()`, `now() > x`, `x >= now() - interval ...`, `now() - x`. */
const COMPARISON = new RegExp(
  String.raw`(?:[<>]=?\s*${NOW})|(?:${NOW}\s*(?:[<>]=?|[-+]))`,
  "i",
);

export function findNowComparisons({ source }: { source: string }): string[] {
  const hits: string[] = [];
  for (const match of source.matchAll(SQL_TEMPLATE)) {
    const body = match[1] ?? "";
    if (COMPARISON.test(body))
      hits.push(body.replaceAll(/\s+/g, " ").slice(0, 100));
  }
  return hits;
}

describe("sql now() comparisons", () => {
  test("no source file compares a column with SQL now()", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.test\.tsx?$|\.d\.ts$|node_modules|\.tsbuild/.test(file))
          continue;
        for (const hit of findNowComparisons({
          source: readFileSync(join(ROOT, file), "utf8"),
        })) {
          offenders.push(`${file}: ${hit}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the guard flags the lease's original statement and its variants", () => {
    expect(
      findNowComparisons({
        source:
          "setWhere: sql`${leases.expiresAt} < now() or ${leases.holder} = ${holder}`,",
      }),
    ).toHaveLength(1);
    expect(
      findNowComparisons({
        source: "sql`${t.at} > now() - interval '1 hour'`",
      }),
    ).toHaveLength(1);
    expect(
      findNowComparisons({ source: "sql<boolean>`now() >= ${t.expiresAt}`" }),
    ).toHaveLength(1);
    expect(
      findNowComparisons({ source: "sql`${t.at} <= CURRENT_TIMESTAMP`" }),
    ).toHaveLength(1);
  });

  test("the guard accepts assigning now() and comparing through a bound Date", () => {
    expect(
      findNowComparisons({
        source: "sql`UPDATE secrets SET updated_at = now() WHERE id = ${id}`",
      }),
    ).toEqual([]);
    expect(findNowComparisons({ source: "updatedAt: sql`now()`," })).toEqual(
      [],
    );
    expect(
      findNowComparisons({
        source:
          "setWhere: or(lt(leases.expiresAt, current), eq(leases.holder, holder))",
      }),
    ).toEqual([]);
  });
});
