import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: the health-check status-run row rule (who may see which runs of which
 * system and check) lives in ONE module,
 * `core/healthcheck-backend/src/status-run-scope.ts`. It was once applied by
 * two (`status-run-access.ts` for `getAggregatedHistory`, `status-run-scope.ts`
 * for `getHistory` / `getRunStats`): the same rule written twice drifts the
 * first time one copy is fixed.
 */

const ROOT = join(import.meta.dir, "..");
const OWNER = "core/healthcheck-backend/src/status-run-scope.ts";
const ROUTER = "core/healthcheck-backend/src/router.ts";
/** A second definition of the rule: a row-scope resolver or allow check. */
const SECOND_DEFINITION =
  /export\s+(?:async\s+)?function\s+\w*(?:StatusRun|statusRun)\w*\s*\(|export\s+interface\s+StatusRunFilter\b/;

describe("the status-run row rule has one source", () => {
  test("the former duplicate module is gone", () => {
    expect(existsSync(join(ROOT, "core/healthcheck-backend/src/status-run-access.ts"))).toBe(false);
  });

  test("no other module defines a status-run scope resolver, allow check or filter type", async () => {
    const offenders: string[] = [];
    for await (const file of new Glob("core/healthcheck-backend/src/**/*.ts").scan(ROOT)) {
      if (file === OWNER || /\.test\.ts$/.test(file)) continue;
      if (SECOND_DEFINITION.test(readFileSync(join(ROOT, file), "utf8"))) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  test("every status run read decides through the owner", () => {
    const router = readFileSync(join(ROOT, ROUTER), "utf8");
    expect(router).toContain('from "./status-run-scope"');
    const handler = (name: string) => {
      const start = router.indexOf(`${name}: os.${name}.handler(`);
      expect(start).toBeGreaterThan(-1);
      return router.slice(start, start + 1500);
    };
    expect(handler("getAggregatedHistory")).toContain("decideStatusRunScope(");
    // getHistory / getRunStats go through the shared resolveStatusRunScope.
    expect(router).toMatch(/const resolveStatusRunScope = [\s\S]*?decideStatusRunScope\(/);
    expect(handler("getHistory")).toContain("resolveStatusRunScope(");
    expect(handler("getRunStats")).toContain("resolveStatusRunScope(");
  });

  test("the guard catches a second definition", () => {
    expect(SECOND_DEFINITION.test("export async function resolveStatusRunFilterForCaller(")).toBe(true);
    expect(SECOND_DEFINITION.test("export function statusRunFilterAllows({")).toBe(true);
    expect(SECOND_DEFINITION.test("export interface StatusRunFilter {")).toBe(true);
    expect(SECOND_DEFINITION.test("import type { StatusRunFilter } from \"./status-run-scope\";")).toBe(false);
  });
});
