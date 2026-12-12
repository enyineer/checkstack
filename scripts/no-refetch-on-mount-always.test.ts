/**
 * Guard: no frontend read uses `refetchOnMount: "always"`.
 *
 * The app remounts once per page load when the auth plugin replaces the
 * access placeholder (PlaceholderApiBoundary). A plugin client's read that
 * is in flight then finishes into the cache and the remount reuses it, so a
 * page sends each read once (`core/e2e/tests/request-count.spec.ts`). A query
 * with `refetchOnMount: "always"` ignores that and is sent again on the
 * remount: Home's announcement cards sent `getActiveAnnouncements` twice.
 * Freshness comes from mutations and realtime signals invalidating the
 * plugin's queries, never from refetching on every mount.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (/\.tsx?$/.test(entry) && !entry.includes(".test.")) out.push(full);
  }
  return out;
}

const files = ["core", "plugins"].flatMap((root) =>
  readdirSync(path.join(ROOT, root))
    .map((name) => path.join(ROOT, root, name, "src"))
    .filter((dir) => {
      try {
        return statSync(dir).isDirectory();
      } catch {
        return false;
      }
    })
    .flatMap((dir) => listSources(dir)),
);

describe("one request per read on a page load", () => {
  it('no query refetches on every mount (refetchOnMount: "always")', () => {
    const offenders = files
      .filter((file) =>
        /refetchOnMount:\s*["']always["']/.test(readFileSync(file, "utf8")),
      )
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
  });
});
