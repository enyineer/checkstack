import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Glob } from "bun";

/**
 * Two routes that render the SAME page export (a list and the list with a row
 * selected) must pass one shared `load` function. The shell builds one lazy
 * component per distinct `load`, so two inline loaders make React remount the
 * page on every click between the routes: the health check run history lost
 * its page, date range and scroll each time a run was opened.
 */
const ROOT = path.resolve(import.meta.dir, "..");

const INLINE_ROUTE_LOAD =
  /route:\s*[\w.]+,\s*load:\s*\(\)\s*=>\s*import\(\s*"([^"]+)"\s*\)\.then\(\s*\(\s*\w+\s*\)\s*=>\s*\(\{\s*default:\s*\w+\.(\w+)/g;

/** `module#export` pairs that more than one route loads inline. */
export function findDuplicatedInlinePageLoads({ source }: { source: string }): string[] {
  const seen = new Map<string, number>();
  for (const match of source.matchAll(INLINE_ROUTE_LOAD)) {
    const key = `${match[1]}#${match[2]}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return [...seen].filter(([, count]) => count > 1).map(([key]) => key);
}

describe("routes rendering one page share one loader", () => {
  it("detects the pattern", () => {
    const route = (id: string) =>
      `{ route: r.${id}, load: () => import("./pages/A").then((m) => ({ default: m.Page })) },`;
    expect(findDuplicatedInlinePageLoads({ source: route("a") + route("b") })).toEqual([
      "./pages/A#Page",
    ]);
    expect(findDuplicatedInlinePageLoads({ source: route("a") })).toEqual([]);
  });

  it("no frontend plugin loads one page inline from two routes", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*-frontend/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/node_modules|\.test\.tsx?$/.test(file))
      .flatMap((file) =>
        findDuplicatedInlinePageLoads({
          source: readFileSync(path.join(ROOT, file), "utf8"),
        }).map((key) => `${file}: ${key}`),
      );
    expect(offenders).toEqual([]);
  });
});
