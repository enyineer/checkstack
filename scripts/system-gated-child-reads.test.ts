import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
// Root scripts import workspace code via relative SOURCE paths.
import type { ProcedureWithMeta } from "../core/common/src/index.ts";

/**
 * Guard: a READ gated by `parent` / `parentRecord` on `catalog.system` that
 * returns objects of a TEAM-SCOPED child type filters those objects per
 * caller in its handler.
 *
 * The gate proves only that the caller may read the SYSTEM. It says nothing
 * about a child object (incident, maintenance, SLO, health check, ...) a team
 * marked private: without a handler filter every reader of the system, an
 * anonymous caller of a public endpoint included, receives the private object
 * in full. `maintenance.getMaintenanceWindowsForRange` shipped exactly that
 * leak after its siblings had been fixed, so the class is pinned here.
 *
 * Detection: every procedure whose `instanceAccess` is `parent` /
 * `parentRecord` on `catalog.system`, whose `ai.effect` is `read` and whose
 * own access rule belongs to a team-scopable resource (`defineResource`,
 * `teamScopable: true`; a standalone rule such as `healthcheck.status` has no
 * private instances). Its handler (`os.<name>.handler(` in
 * the owning backend) must call one of the per-caller readability filters.
 */

const ROOT = join(import.meta.dir, "..");
const COMMONS = ["core/*-common/src/index.ts", "plugins/*-common/src/index.ts"];
const SYSTEM_TYPE = "catalog.system";

/** Calls that narrow a list to what the caller may read. */
export const READ_FILTER_CALL =
  /\b(?:keepReadable\w*|filterReadableObjectIds|readable\w*Ids|filter\w*ForCaller|scope\w*ForCaller|edgesVisibleToCaller)\s*\(/;

interface RuleLike {
  qualifiedId: string;
  teamScopable?: boolean;
}

interface InstanceAccessLike {
  by: string;
  type?: unknown;
}

function isClientDefinition(value: unknown): value is {
  pluginId: string;
  contract: Record<string, unknown>;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    "pluginId" in value &&
    "contract" in value &&
    typeof (value as { contract: unknown }).contract === "object"
  );
}

function isProcedure(value: unknown): value is ProcedureWithMeta {
  return typeof value === "object" && value !== null && "~orpc" in value;
}

/** `plugin.resource.level` -> `plugin.resource`. */
function ruleType(qualifiedId: string): string {
  return qualifiedId.slice(0, qualifiedId.lastIndexOf("."));
}

interface Candidate {
  pluginId: string;
  procedure: string;
  childType: string;
}

async function systemGatedChildReads(): Promise<Candidate[]> {
  const procs: Array<{
    pluginId: string;
    procedure: string;
    ia: InstanceAccessLike;
    rule: RuleLike | undefined;
    effect: string | undefined;
  }> = [];
  const seen = new Set<string>();
  for (const pattern of COMMONS) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      const mod = (await import(join(ROOT, file))) as Record<string, unknown>;
      for (const value of Object.values(mod)) {
        if (!isClientDefinition(value)) continue;
        for (const [procedure, proc] of Object.entries(value.contract)) {
          if (!isProcedure(proc)) continue;
          const key = `${value.pluginId}.${procedure}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const meta = proc["~orpc"].meta;
          const ia = meta.instanceAccess as InstanceAccessLike | undefined;
          const rule: RuleLike | undefined = meta.access?.[0];
          const ai = "ai" in meta ? (meta.ai as { effect?: string } | undefined) : undefined;
          if (ia) {
            procs.push({
              pluginId: value.pluginId,
              procedure,
              ia,
              rule,
              effect: ai?.effect,
            });
          }
        }
      }
    }
  }
  const out: Candidate[] = [];
  for (const p of procs) {
    if (p.ia.by !== "parent" && p.ia.by !== "parentRecord") continue;
    if (p.ia.type !== SYSTEM_TYPE || p.effect !== "read" || !p.rule) continue;
    if (!("teamScopable" in p.rule) || p.rule.teamScopable !== true) continue;
    const childType = ruleType(p.rule.qualifiedId);
    if (childType === SYSTEM_TYPE) continue;
    out.push({ pluginId: p.pluginId, procedure: p.procedure, childType });
  }
  return out;
}

/** Backend source files of a plugin id (core and plugins). */
function backendSources(pluginId: string): string[] {
  const files: string[] = [];
  for (const base of ["core", "plugins"]) {
    const dir = join(ROOT, base, `${pluginId}-backend`, "src");
    if (!existsSync(dir)) continue;
    for (const file of new Glob("**/*.ts").scanSync(dir)) {
      if (/\.test\.ts$/.test(file)) continue;
      files.push(join(dir, file));
    }
  }
  return files;
}

/**
 * The text of `os.<procedure>.handler(...)`: from the call to the next handler
 * of the same router (or the end of the file).
 */
export function handlerBody({
  source,
  procedure,
}: {
  source: string;
  procedure: string;
}): string | undefined {
  const start = source.search(
    new RegExp(String.raw`\bos\.${procedure}\s*\.handler\(`),
  );
  if (start === -1) return undefined;
  const rest = source.slice(start + 1);
  const next = rest.search(/\bos\.\w+\s*\.handler\(/);
  return next === -1 ? rest : rest.slice(0, next);
}

describe("system-gated reads of team-scoped child objects", () => {
  test("filter the children per caller in the handler", async () => {
    const candidates = await systemGatedChildReads();
    const names = candidates.map((c) => `${c.pluginId}.${c.procedure}`);
    // The detector sees the class (a vacuous pass proves nothing).
    expect(names).toContain("maintenance.getMaintenanceWindowsForRange");
    expect(names).toContain("incident.getIncidentsForSystem");
    expect(names).toContain("slo.getObjectivesForSystem");

    const offenders: string[] = [];
    for (const candidate of candidates) {
      const bodies = backendSources(candidate.pluginId)
        .map((file) =>
          handlerBody({
            source: readFileSync(file, "utf8"),
            procedure: candidate.procedure,
          }),
        )
        .filter((body): body is string => body !== undefined);
      if (bodies.length === 0) {
        offenders.push(
          `${candidate.pluginId}.${candidate.procedure}: handler not found`,
        );
        continue;
      }
      if (!bodies.some((body) => READ_FILTER_CALL.test(body))) {
        offenders.push(
          `${candidate.pluginId}.${candidate.procedure}: returns ${candidate.childType} objects without a per-caller read filter`,
        );
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the handler extractor and filter pattern recognise the shapes", () => {
    const source = [
      "a: os.a.handler(async () => list()),",
      "b: os.b.handler(async ({ context }) => keepReadableMaintenances({ ...context })),",
      "c: os.c.handler(async () => 1),",
    ].join("\n");
    const a = handlerBody({ source, procedure: "a" });
    const b = handlerBody({ source, procedure: "b" });
    expect(a).toBeDefined();
    expect(READ_FILTER_CALL.test(a ?? "")).toBe(false);
    expect(READ_FILTER_CALL.test(b ?? "")).toBe(true);
    expect(handlerBody({ source, procedure: "missing" })).toBeUndefined();
  });
});
