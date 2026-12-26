import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a raw `sql<Date ...>` aggregate over a zone-less `timestamp` column
 * MUST be mapped with `.mapWith(<column>)`.
 *
 * Postgres returns `timestamp` as a string without an offset. Drizzle's column
 * mapper reads it as UTC, but a raw `sql` expression skips that mapper, so a
 * later `new Date(row.value)` reads the string in the PROCESS time zone and
 * shifts it by the zone offset. Home "Since" showed "1h" for a failure that was
 * 90 seconds old (CET server) because `min(runs.timestamp)` was selected this
 * way; `listServices` in tracestream had the same bug before.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"];
/** `sql<...Date...>` followed by its template literal and the optional mapWith. */
const RAW_DATE_SQL = /sql<[^>]*\bDate\b[^>]*>`[^`]*`(\.mapWith\()?/g;

function findUnmappedDateSql({ source }: { source: string }): string[] {
  const hits: string[] = [];
  for (const match of source.matchAll(RAW_DATE_SQL)) {
    if (!match[1]) hits.push(match[0].slice(0, 80));
  }
  return hits;
}

describe("raw timestamp aggregates", () => {
  test("every raw sql<Date> expression is mapped through its column", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.test\.tsx?$|\.d\.ts$|node_modules|\.tsbuild/.test(file)) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        for (const hit of findUnmappedDateSql({ source })) {
          offenders.push(`${file}: ${hit}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the guard flags the original unmapped aggregate and accepts the mapped one", () => {
    expect(
      findUnmappedDateSql({ source: "since: sql<Date | string>`min(${runs.timestamp})`," }),
    ).toHaveLength(1);
    expect(
      findUnmappedDateSql({
        source: "since: sql<Date>`min(${runs.timestamp})`.mapWith(runs.timestamp),",
      }),
    ).toEqual([]);
  });
});
