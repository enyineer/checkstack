#!/usr/bin/env bun
/**
 * AI exposure guard (CI). Every contract procedure whose `userType` is
 * `public`, `authenticated` or `user` MUST declare `meta.ai` (an `effect` +
 * non-empty `description`, an `exclude` reason, or a typed `handTool` ref), so the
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
} from "../core/common/src/ai-exposure-audit.ts";
import {
  collectContractProcedures,
  isAiExposable,
} from "../core/scripts/src/doctor/contracts.ts";

const CONTRACT_GLOBS = [
  "core/*-common/src/rpc-contract.ts",
  "plugins/*-common/src/rpc-contract.ts",
];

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
    const procedures = collectContractProcedures({ module: mod });
    totalProcedures += procedures.size;
    const gaps = auditContractAiExposure({ procedures });
    for (const meta of procedures.values()) {
      if (isAiExposable({ meta })) requiredProcedures++;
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
    `Found ${gapCount} procedure(s) with invalid \`ai\` exposure ` +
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
