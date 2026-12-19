import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { healthCheckContract } from "@checkstack/healthcheck-common";

/**
 * Guard: a procedure that is gated on a catalog SYSTEM (`parent` /
 * `parentRecord`) and whose output names individual health checks
 * (`configurationId` / `configurationName`) MUST narrow those entries to the
 * checks the caller may see. The system gate says nothing about a check a team
 * marked private: `getBulkSystemHealthStatus` and its siblings leaked private
 * check names and ids to every reader of the system until this guard existed.
 *
 * The handler proves it by calling `checkVisibility(` (status reads, see
 * `statusVisibleCheckIds`) or `keepReadableConfigurations(` (configuration
 * reads). Behavior is pinned by `router-status-check-visibility.test.ts` and
 * `system-read-filter.test.ts`; this test makes a NEW per-system procedure
 * that names checks fail until it is filtered or explicitly listed here.
 */

/** Procedures that name checks but are intentionally NOT filtered, and why. */
const EXEMPT: Record<string, string> = {};

/**
 * Procedures whose output is a record KEYED by configuration id (the id is a
 * key, not a `configurationId` field, so the schema scan cannot see it).
 */
const KEYED_BY_CONFIGURATION_ID = ["getSystemCheckHeartbeats"];

interface ProcInternals {
  outputSchema?: unknown;
  meta?: { instanceAccess?: { by?: string; type?: string } };
}

function internals(proc: unknown): ProcInternals {
  const orpc = (proc as { "~orpc"?: ProcInternals })["~orpc"];
  return orpc ?? {};
}

const SOURCE = readFileSync(join(import.meta.dir, "router.ts"), "utf8");

/** The handler body of `name` in router.ts, up to the next sibling handler. */
function handlerBody(name: string): string {
  const start = SOURCE.indexOf(`${name}: os.${name}.handler(`);
  if (start === -1) return "";
  const rest = SOURCE.slice(start + 1);
  const next = rest.search(/\n {4}[A-Za-z]+: os\.[A-Za-z]+\.handler\(/);
  return next === -1 ? rest : rest.slice(0, next);
}

describe("per-system procedures that name health checks filter them by visibility", () => {
  const candidates = Object.entries(healthCheckContract).filter(([name, proc]) => {
    const { outputSchema, meta } = internals(proc);
    const ia = meta?.instanceAccess;
    if (ia?.type !== "catalog.system") return false;
    if (ia.by !== "parent" && ia.by !== "parentRecord") return false;
    if (KEYED_BY_CONFIGURATION_ID.includes(name)) return true;
    const json = JSON.stringify(
      z.toJSONSchema(outputSchema as z.ZodType, { unrepresentable: "any" }),
    );
    return json.includes('"configurationId"') || json.includes('"configurationName"');
  });

  test("the guard finds the status reads (it is not vacuous)", () => {
    const names = candidates.map(([name]) => name);
    for (const expected of [
      "getSystemHealthStatus",
      "getBulkSystemHealthStatus",
      "getBulkSystemHealthMatrix",
      "getSystemHealthOverview",
      "getSystemCheckHeartbeats",
      "getSystemAssociations",
    ]) {
      expect(names).toContain(expected);
    }
  });

  test("each one narrows its per-check entries (or is exempt with a reason)", () => {
    const unfiltered = candidates
      .map(([name]) => name)
      .filter((name) => !(name in EXEMPT))
      .filter((name) => {
        const body = handlerBody(name);
        return !(body.includes("checkVisibility(") || body.includes("keepReadableConfigurations("));
      });
    expect(unfiltered).toEqual([]);
  });
});
