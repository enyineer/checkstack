#!/usr/bin/env bun
/**
 * AI exposure guard (CI). Every contract procedure whose `userType` is
 * `public`, `authenticated` or `user` MUST declare `meta.ai` (an `effect` +
 * non-empty `description`, an `exclude` reason, or a `coveredBy` tool), so the
 * AI/MCP tool surface can never silently miss a user-facing capability.
 * `service` and `anonymous` procedures are never exposed and are skipped.
 *
 * Imports every `core/*-common/src/rpc-contract.ts` and
 * `plugins/*-common/src/rpc-contract.ts` and runs the pure
 * `auditContractAiExposure` (core/common) per contract.
 *
 * Exit 0 = clean, 1 = gaps found (or a contract could not be imported).
 * Run: `bun run check:ai-exposure`.
 */

import { Glob } from "bun";
// Root scripts import workspace code via relative SOURCE paths (there is no
// `@checkstack/*` symlink at the repo root) - see scripts/generate-sdk.ts.
import {
  auditContractAiExposure,
  type AiExposureGap,
  type ProcedureMetadata,
} from "../core/common/src/index.ts";

const CONTRACT_GLOBS = [
  "core/*-common/src/rpc-contract.ts",
  "plugins/*-common/src/rpc-contract.ts",
];

type ProcMeta = Pick<ProcedureMetadata, "userType" | "ai" | "operationType">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Read `proc["~orpc"].meta` when it looks like a procedure's metadata. */
function procMeta(proc: unknown): ProcMeta | undefined {
  if (!isRecord(proc)) return undefined;
  const orpc = proc["~orpc"];
  if (!isRecord(orpc) || !isRecord(orpc.meta)) return undefined;
  const meta = orpc.meta;
  if (typeof meta.userType !== "string") return undefined;
  return meta as unknown as ProcMeta;
}

/** Collect `key -> meta` for every procedure in a (possibly nested) contract. */
function collectProcedures({
  value,
  prefix,
  into,
}: {
  value: unknown;
  prefix: string;
  into: Map<string, ProcMeta>;
}): void {
  const meta = procMeta(value);
  if (meta) {
    into.set(prefix, meta);
    return;
  }
  if (!isRecord(value) || Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    collectProcedures({
      value: child,
      prefix: prefix ? `${prefix}.${key}` : key,
      into,
    });
  }
}

function pluginName(file: string): string {
  const match = /(?:core|plugins)\/([^/]+)\/src\//.exec(file);
  return match?.[1] ?? file;
}

async function main(): Promise<void> {
  const files: string[] = [];
  for (const pattern of CONTRACT_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) files.push(file);
  }
  files.sort();

  const importErrors: string[] = [];
  const gapsByPlugin = new Map<string, AiExposureGap[]>();
  let totalProcedures = 0;
  let requiredProcedures = 0;

  for (const file of files) {
    let mod: Record<string, unknown>;
    try {
      mod = (await import(`../${file}`)) as Record<string, unknown>;
    } catch (error) {
      importErrors.push(`${file}: ${(error as Error).message.split("\n")[0]}`);
      continue;
    }
    const procedures = new Map<string, ProcMeta>();
    // The same contract is often re-exported (e.g. inside a client definition);
    // audit each procedure once, keyed by its metadata object identity.
    const seen = new Set<ProcMeta>();
    for (const [exportName, exported] of Object.entries(mod)) {
      const found = new Map<string, ProcMeta>();
      collectProcedures({ value: exported, prefix: "", into: found });
      // Only treat the export as a contract when it holds named procedures.
      for (const [key, meta] of found) {
        if (key === "" || seen.has(meta)) continue;
        seen.add(meta);
        procedures.set(`${exportName}.${key}`, meta);
      }
    }
    totalProcedures += procedures.size;
    const gaps = auditContractAiExposure({ procedures });
    for (const meta of procedures.values()) {
      if (
        meta.userType === "public" ||
        meta.userType === "authenticated" ||
        meta.userType === "user"
      ) {
        requiredProcedures++;
      }
    }
    if (gaps.length > 0) gapsByPlugin.set(pluginName(file), gaps);
  }

  if (importErrors.length > 0) {
    console.error("Could not import some contracts (cannot audit them):");
    for (const error of importErrors) console.error(`   - ${error}`);
    process.exit(1);
  }

  const gapCount = [...gapsByPlugin.values()].reduce(
    (sum, gaps) => sum + gaps.length,
    0,
  );

  if (gapCount === 0) {
    console.log(
      `AI exposure is complete (${files.length} contracts, ${requiredProcedures} exposable procedures, no gaps).`,
    );
    return;
  }

  console.error(
    `Found ${gapCount} procedure(s) with missing or invalid \`ai\` exposure ` +
      `(see core/common AiProcedureExposure):`,
  );
  for (const [plugin, gaps] of [...gapsByPlugin].toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    console.error(`\n  ${plugin} (${gaps.length}):`);
    for (const gap of gaps) {
      console.error(`    - ${gap.procedure}: ${gap.message}`);
    }
  }
  console.error(
    `\nSummary: ${gapCount} gap(s) across ${gapsByPlugin.size} plugin(s); ` +
      `${requiredProcedures} exposable of ${totalProcedures} procedures in ${files.length} contracts.`,
  );
  process.exit(1);
}

await main();
