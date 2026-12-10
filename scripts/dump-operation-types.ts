#!/usr/bin/env bun
/**
 * Dumps every contract procedure's effective `operationType` plus its `ai`
 * shape, as a stable sorted JSON map. `operation-types.test.ts` pins the
 * derivation rule (operationType comes from `ai.effect`) against the recorded
 * baseline `scripts/fixtures/operation-types.json`.
 *
 * Run: `bun scripts/dump-operation-types.ts [out.json]` (stdout without a path).
 */
import { Glob } from "bun";
import { writeFileSync } from "node:fs";

const CONTRACT_GLOBS = [
  "core/*-common/src/rpc-contract.ts",
  "core/*-common/src/tour-contract.ts",
  "plugins/*-common/src/rpc-contract.ts",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export interface OperationTypeRow {
  operationType: string;
  userType: string;
  ai: string;
}

function aiKind(ai: unknown): string {
  if (!isRecord(ai)) return "none";
  if ("effect" in ai) return `effect:${String(ai.effect)}`;
  if ("exclude" in ai) return "exclude";
  if ("handTool" in ai) return "handTool";
  if ("tool" in ai) return "tool";
  return "unknown";
}

function collect({
  value,
  prefix,
  into,
}: {
  value: unknown;
  prefix: string;
  into: Map<string, Record<string, unknown>>;
}): void {
  if (!isRecord(value)) return;
  const orpc = value["~orpc"];
  if (
    isRecord(orpc) &&
    isRecord(orpc.meta) &&
    typeof orpc.meta.userType === "string"
  ) {
    into.set(prefix, orpc.meta);
    return;
  }
  if (Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    collect({ value: child, prefix: prefix ? `${prefix}.${key}` : key, into });
  }
}

export async function dumpOperationTypes(): Promise<
  Record<string, OperationTypeRow>
> {
  const files: string[] = [];
  for (const pattern of CONTRACT_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) files.push(file);
  }
  files.sort();
  const out: Record<string, OperationTypeRow> = {};
  for (const file of files) {
    const mod = (await import(`../${file}`)) as Record<string, unknown>;
    const seen = new Set<Record<string, unknown>>();
    for (const [exportName, exported] of Object.entries(mod)) {
      const found = new Map<string, Record<string, unknown>>();
      collect({ value: exported, prefix: "", into: found });
      for (const [key, meta] of found) {
        if (key === "" || seen.has(meta)) continue;
        seen.add(meta);
        out[`${file}#${exportName}.${key}`] = {
          operationType: String(meta.operationType),
          userType: String(meta.userType),
          ai: aiKind(meta.ai),
        };
      }
    }
  }
  return Object.fromEntries(
    Object.entries(out).toSorted(([a], [b]) => a.localeCompare(b)),
  );
}

if (import.meta.main) {
  const rows = await dumpOperationTypes();
  const json = JSON.stringify(rows, null, 2) + "\n";
  const target = process.argv.find((a) => a.endsWith(".json"));
  if (target) writeFileSync(target, json);
  else process.stdout.write(json);
}
