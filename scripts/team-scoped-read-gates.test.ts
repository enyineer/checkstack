import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
// Root scripts import workspace code via relative SOURCE paths.
import {
  resolveProcedureGate,
  type ProcedureWithMeta,
} from "../core/common/src/index.ts";

/**
 * Guard: a frontend that reads a bulk-by-parent (`parentRecord`) procedure never decides whether to
 * call it (or what to show) with `useAccess(<the procedure's own rule>)`. That
 * checks the GLOBAL rule only, so a team member who reaches the data through a
 * team grant is shown nothing, or a wrong default. The bug this pins: the
 * system page header gated `triage.getIssues` on `useAccess(triageAccess.issues)`
 * and showed "Up" to a team member while the system was down. Use
 * `useProcedureAccess(contract.proc)` / `useGatedQuery`, which derive the gate
 * (team path included) from the contract.
 */

const ROOT = join(import.meta.dir, "..");
const COMMONS = ["core/*-common/src/index.ts", "plugins/*-common/src/index.ts"];
const FRONTENDS = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
];

interface RuleLike {
  qualifiedId: string;
}

function isRule(value: unknown): value is RuleLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "qualifiedId" in value &&
    typeof (value as { qualifiedId: unknown }).qualifiedId === "string"
  );
}

function isClientDefinition(value: unknown): value is {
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

/** `triageAccess.issues` style source paths of every exported rule, by qualified id. */
function collectRulePaths({
  name,
  value,
  depth,
  into,
}: {
  name: string;
  value: unknown;
  depth: number;
  into: Map<string, Set<string>>;
}): void {
  if (isRule(value)) {
    const paths = into.get(value.qualifiedId) ?? new Set<string>();
    paths.add(name);
    into.set(value.qualifiedId, paths);
    return;
  }
  if (depth >= 3 || typeof value !== "object" || value === null) return;
  if (Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    collectRulePaths({ name: `${name}.${key}`, value: child, depth: depth + 1, into });
  }
}

interface TeamScopedRead {
  procedure: string;
  rulePaths: string[];
}

async function teamScopedReads(): Promise<TeamScopedRead[]> {
  const rulePaths = new Map<string, Set<string>>();
  const procedures: Array<{ procedure: string; ruleId: string }> = [];
  for (const pattern of COMMONS) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      const mod = (await import(join(ROOT, file))) as Record<string, unknown>;
      for (const [name, value] of Object.entries(mod)) {
        if (/Access$/.test(name)) {
          collectRulePaths({ name, value, depth: 0, into: rulePaths });
        }
        if (!isClientDefinition(value)) continue;
        for (const [procedure, proc] of Object.entries(value.contract)) {
          if (!isProcedure(proc)) continue;
          const meta = proc["~orpc"].meta;
          if (meta.userType === "service" || (meta.access ?? []).length === 0) continue;
          const gate = resolveProcedureGate({ procedure: proc });
          // A bulk read keyed by parent (`parentRecord`): its gate is never the
          // global rule alone (a team grant on any parent admits), so a
          // `useAccess(<own rule>)` gate on it is always the team-scoped bug.
          if (gate.kind !== "recordScoped") continue;
          procedures.push({ procedure, ruleId: gate.accessRule.qualifiedId });
        }
      }
    }
  }
  return procedures.map(({ procedure, ruleId }) => ({
    procedure,
    rulePaths: [...(rulePaths.get(ruleId) ?? [])],
  }));
}

describe("team-scoped reads in the frontend", () => {
  test("are never gated on their own rule held globally (useAccess)", async () => {
    const reads = await teamScopedReads();
    expect(reads.some((read) => read.procedure === "getIssues")).toBe(true);
    const offenders: string[] = [];
    for (const pattern of FRONTENDS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        if (!source.includes("useAccess(")) continue;
        for (const read of reads) {
          if (
            !source.includes(`.${read.procedure}.useQuery(`) &&
            !source.includes(`.${read.procedure}.useGatedQuery(`)
          ) {
            continue;
          }
          for (const path of read.rulePaths) {
            const pattern = new RegExp(
              String.raw`useAccess\(\s*${path.replaceAll(".", String.raw`\.`)}\s*[,)]`,
            );
            if (pattern.test(source)) {
              offenders.push(`${file}: ${read.procedure} gated on useAccess(${path})`);
            }
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
