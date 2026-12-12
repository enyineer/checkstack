/**
 * Guard: a value interpolated into a SQL LIKE / ILIKE pattern goes through
 * `containsPattern` / `prefixPattern` / `escapeLikePattern`
 * (`@checkstack/backend-api`). A raw `%${query}%` treats `_` and `%` in the
 * value as wildcards: a search for `a_b` matches `aXb`, and a prefix match over
 * identifiers (the follow migration matched `<spec>.%`) picks up rows that
 * belong to something else.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

/** A LIKE pattern built from a template literal that interpolates a value. */
export function rawLikeInterpolation({ source }: { source: string }): boolean {
  return (
    /\bi?like\(\s*[^,]+,\s*`[^`]*\$\{/.test(source) ||
    /\b(?:i?like)\s+\$\{\s*`[^`]*\$\{/i.test(source)
  );
}

describe("LIKE patterns are escaped", () => {
  it("no raw interpolation into a LIKE pattern", () => {
    const offenders = [...new Glob("{core,plugins}/*-backend/src/**/*.ts").scanSync({ cwd: ROOT })]
      .filter((file) => !file.endsWith(".test.ts"))
      .filter((file) => rawLikeInterpolation({ source: readFileSync(path.join(ROOT, file), "utf8") }));
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern", () => {
    expect(rawLikeInterpolation({ source: "ilike(t.name, `%${query}%`)" })).toBe(true);
    expect(rawLikeInterpolation({ source: "sql`${c} ILIKE ${`%${q}%`}`" })).toBe(true);
    expect(rawLikeInterpolation({ source: "ilike(t.name, containsPattern(query))" })).toBe(false);
    expect(rawLikeInterpolation({ source: 'like(t.id, "tips.tour.%")' })).toBe(false);
  });
});
