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
 * Guard: an access rule that guards a bulk-by-parent (`parentRecord`) read is
 * never checked with `useAccess(<rule>)` anywhere in a frontend. That checks
 * the GLOBAL rule only, so a team member who reaches the data through a team
 * grant is shown nothing, or a wrong default. The bugs this pins: the system
 * page header gated `triage.getIssues` on `useAccess(triageAccess.issues)` and
 * showed "Up" to a team member while the system was down; the Health checks
 * list, catalog badges, dependency panels and the recent-activity feed gated
 * health status on `useAccess(healthCheckAccess.status)` and showed "No data"
 * to team members. Use `useProcedureAccess(contract.proc)` / `useGatedQuery`,
 * which derive the gate (team path included) from the contract; for a
 * global-only procedure of the same rule that resolves to the same verdict, so
 * nothing is lost by always naming the procedure.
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

/** `useAccess(<path>)` calls in `source` for any of `rulePaths`, also split over lines. */
function globalRuleGates({
  source,
  rulePaths,
}: {
  source: string;
  rulePaths: string[];
}): string[] {
  return rulePaths.filter((rulePath) =>
    new RegExp(
      String.raw`useAccess\(\s*${rulePath.replaceAll(".", String.raw`\.`)}\s*[,)]`,
    ).test(source),
  );
}

describe("team-scoped reads in the frontend", () => {
  test("their rules are never gated as a global rule (useAccess)", async () => {
    const reads = await teamScopedReads();
    expect(reads.some((read) => read.procedure === "getIssues")).toBe(true);
    expect(reads.some((read) => read.procedure === "getBulkSystemHealthStatus")).toBe(true);
    const rulePaths = [...new Set(reads.flatMap((read) => read.rulePaths))];
    expect(rulePaths).toContain("healthCheckAccess.status");
    expect(rulePaths).toContain("triageAccess.issues");
    const offenders: string[] = [];
    for (const pattern of FRONTENDS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        if (!source.includes("useAccess(")) continue;
        for (const rulePath of globalRuleGates({ source, rulePaths })) {
          offenders.push(`${file}: useAccess(${rulePath})`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("recognises the pattern, also split over lines", () => {
    const rulePaths = ["healthCheckAccess.status"];
    expect(
      globalRuleGates({ source: "accessApi.useAccess(\n  healthCheckAccess.status,\n);", rulePaths }),
    ).toEqual(rulePaths);
    expect(globalRuleGates({ source: "accessApi.useAccess(healthCheckAccess.status)", rulePaths })).toEqual(
      rulePaths,
    );
    expect(
      globalRuleGates({
        source: "accessApi.useProcedureAccess(HealthCheckApi.contract.getBulkSystemHealthStatus)",
        rulePaths,
      }),
    ).toEqual([]);
    expect(globalRuleGates({ source: "readAccess: healthCheckAccess.status,", rulePaths })).toEqual([]);
    // A longer path that merely starts with the rule path is a different rule.
    expect(
      globalRuleGates({ source: "useAccess(healthCheckAccess.statusAdmin)", rulePaths }),
    ).toEqual([]);
  });
});
