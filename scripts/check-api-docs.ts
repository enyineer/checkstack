#!/usr/bin/env bun
/**
 * API docs guard (CI). Every contract procedure MUST be documented: either an
 * authored `meta.docs.summary` or an `meta.ai.description` the summary can be
 * derived from. The summary is what the in-app API reference, the OpenAPI
 * document, the SDK docs and the `api-docs.*` MCP tools show for the endpoint,
 * so an undocumented procedure would be an endpoint that does not explain
 * itself. Malformed `docs` (empty or oversized summary, bad error codes, em
 * dashes) fail too.
 *
 * Walks the same set of contracts the backend serves (one per plugin and
 * version, from the `*Api` client definitions) and runs the pure
 * `auditContractDocs` (core/common) over each.
 *
 * Exit 0 = clean, 1 = gaps found (or a contract could not be imported).
 * Run: `bun run check:api-docs`.
 */

import { type DocumentableMeta } from "../core/common/src/index.ts";
import { auditContractDocs } from "../core/common/src/procedure-docs.ts";
import { contractProcedures, loadApiContracts } from "./lib/api-contracts.ts";

async function main(): Promise<void> {
  const { contracts, importErrors } = await loadApiContracts();
  if (importErrors.length > 0) {
    console.error("Could not import some contracts (cannot audit them):");
    for (const error of importErrors) console.error(`   - ${error}`);
    process.exit(1);
  }

  let total = 0;
  const gapsByContract = new Map<string, string[]>();
  for (const { pluginId, version, contract } of contracts) {
    const procedures = new Map<string, DocumentableMeta>();
    for (const [name, def] of contractProcedures(contract)) {
      if (def.meta) procedures.set(name, def.meta as unknown as DocumentableMeta);
    }
    total += procedures.size;
    const gaps = auditContractDocs({ procedures });
    if (gaps.length > 0) {
      gapsByContract.set(
        `${pluginId} v${version}`,
        gaps.map((gap) => `${gap.procedure}: ${gap.message}`),
      );
    }
  }

  const gapCount = [...gapsByContract.values()].reduce(
    (sum, gaps) => sum + gaps.length,
    0,
  );
  if (gapCount === 0) {
    console.log(
      `API docs are complete (${contracts.length} contracts, ${total} procedures, every one has a summary).`,
    );
    return;
  }

  console.error(
    `Found ${gapCount} procedure(s) without valid API docs (see core/common ProcedureDocs):`,
  );
  for (const [contract, gaps] of gapsByContract) {
    console.error(`\n  ${contract} (${gaps.length}):`);
    for (const gap of gaps) console.error(`    - ${gap}`);
  }
  console.error(
    `\nSummary: ${gapCount} gap(s) in ${gapsByContract.size} contract(s) of ${total} procedures. ` +
      "Add `docs: { summary: \"...\" }` to the procedure's `proc({ ... })`.",
  );
  process.exit(1);
}

await main();
