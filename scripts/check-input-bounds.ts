#!/usr/bin/env bun
/**
 * Input bounds guard (CI). Every string and array in a contract procedure's
 * input must be bounded (`.max()`), so no endpoint accepts an unbounded
 * payload. The same audit runs at plugin-manager boot in development and test
 * (`validateContractInputBounds`); this script runs it over every `*-common`
 * contract. Replaces the per-package `input-bounds.test.ts` files.
 *
 * Exit 0 = clean, 1 = unbounded inputs found (or a contract could not be
 * imported). Run: `bun run check:input-bounds`.
 */

import { Glob } from "bun";
import { auditContractInputBounds } from "../core/common/src/contract-bounds-audit.ts";

const CONTRACT_GLOBS = [
  "core/*-common/src/rpc-contract.ts",
  "plugins/*-common/src/rpc-contract.ts",
];

async function main(): Promise<void> {
  const files: string[] = [];
  for (const pattern of CONTRACT_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) files.push(file);
  }
  files.sort();

  const importErrors: string[] = [];
  const lines: string[] = [];
  const seenSchemas = new WeakSet<object>();
  for (const file of files) {
    let mod: Record<string, unknown>;
    try {
      mod = (await import(`../${file}`)) as Record<string, unknown>;
    } catch (error) {
      importErrors.push(`${file}: ${(error as Error).message.split("\n")[0]}`);
      continue;
    }
    const seen = new Set<string>();
    for (const exported of Object.values(mod)) {
      for (const { procedure, issue } of auditContractInputBounds({
        contract: exported,
        seen: seenSchemas,
      })) {
        const line = `${file} ${procedure}: ${issue}`;
        if (!seen.has(line)) {
          seen.add(line);
          lines.push(line);
        }
      }
    }
  }

  if (importErrors.length > 0) {
    console.error("Could not import some contracts (cannot audit them):");
    for (const error of importErrors) console.error(`   - ${error}`);
    process.exit(1);
  }
  if (lines.length > 0) {
    console.error(`Unbounded procedure inputs (${lines.length}):`);
    for (const line of lines) console.error(`   - ${line}`);
    process.exit(1);
  }
  console.log(`Procedure inputs are bounded (${files.length} contracts).`);
}

await main();
