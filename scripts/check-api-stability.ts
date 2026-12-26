#!/usr/bin/env bun
/**
 * API stability guard + snapshot generator.
 *
 *   bun run generate:api-snapshots   write api-snapshots/<plugin>.v<N>.json
 *   bun run check:api-stability      fail on breaking changes or snapshot drift
 *
 * Every plugin contract version is snapshotted (procedure names, operation
 * type, input/output JSON Schema, deprecation). Removing a procedure or making
 * an incompatible schema change inside an existing version is BREAKING and
 * fails both commands: ship it as a new contract version instead (see
 * `docs/.../architecture/api-versioning.md`). Additive changes only need the
 * snapshot regenerated.
 *
 * Flags:
 *   --write              generate (refuses breaking changes unless --accept-breaking)
 *   --accept-breaking    allow --write to record a breaking change (maintainers only)
 *   --base <git-ref>     also compare against the snapshots committed at <ref>,
 *                        so a PR cannot hide a removal by editing the snapshot
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  contractProcedures,
  deprecationOf,
  loadApiContracts,
  toJsonSchema,
} from "./lib/api-contracts.ts";
import {
  canonicalize,
  compareAllSnapshots,
  findDeprecatedInFirstRelease,
  snapshotFileName,
  type ContractSnapshot,
  type ProcedureSnapshot,
} from "./check-api-stability.logic.ts";

const ROOT = process.cwd();
const SNAPSHOT_DIR = path.join(ROOT, "api-snapshots");
const WRITE = process.argv.includes("--write");
const ACCEPT_BREAKING = process.argv.includes("--accept-breaking");
const baseIndex = process.argv.indexOf("--base");
const BASE_REF = baseIndex === -1 ? undefined : process.argv[baseIndex + 1];

function stripAnnotations(schema: unknown): unknown {
  return schema === null ? null : (JSON.parse(canonicalize(schema)) as unknown);
}

function sortKeys(node: unknown): unknown {
  if (Array.isArray(node)) return node.map((child) => sortKeys(child));
  if (typeof node !== "object" || node === null) return node;
  const record = node as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .toSorted()
      .map((key) => [key, sortKeys(record[key])]),
  );
}

async function buildLiveSnapshots(): Promise<ContractSnapshot[]> {
  const { contracts, importErrors } = await loadApiContracts();
  if (importErrors.length > 0) {
    console.error("Could not import some contracts (cannot snapshot them):");
    for (const error of importErrors) console.error(`   - ${error}`);
    process.exit(1);
  }
  return contracts.map(({ pluginId, version, contract }) => {
    const procedures: Record<string, ProcedureSnapshot> = {};
    for (const [name, def] of [...contractProcedures(contract)].toSorted(
      ([a], [b]) => a.localeCompare(b),
    )) {
      const operationType = def.meta?.operationType;
      const deprecated = deprecationOf(def);
      procedures[name] = {
        operationType:
          operationType === "query" || operationType === "mutation"
            ? operationType
            : "unknown",
        input: stripAnnotations(toJsonSchema({ schema: def.inputSchema, io: "input" })),
        output: stripAnnotations(toJsonSchema({ schema: def.outputSchema, io: "output" })),
        ...(deprecated ? { deprecated } : {}),
      };
    }
    return { pluginId, version, procedures };
  });
}

function readCommitted(): ContractSnapshot[] {
  if (!existsSync(SNAPSHOT_DIR)) return [];
  return readdirSync(SNAPSHOT_DIR)
    .filter((file) => file.endsWith(".json"))
    .toSorted()
    .map(
      (file) =>
        JSON.parse(readFileSync(path.join(SNAPSHOT_DIR, file), "utf8")) as ContractSnapshot,
    );
}

function readAtRef(ref: string): ContractSnapshot[] {
  const list = spawnSync("git", ["ls-tree", "--name-only", ref, "api-snapshots/"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (list.status !== 0) return [];
  const out: ContractSnapshot[] = [];
  for (const file of list.stdout.split("\n").filter((f) => f.endsWith(".json"))) {
    const show = spawnSync("git", ["show", `${ref}:${file}`], { cwd: ROOT, encoding: "utf8" });
    if (show.status === 0) out.push(JSON.parse(show.stdout) as ContractSnapshot);
  }
  return out;
}

function serialize(snapshot: ContractSnapshot): string {
  return `${JSON.stringify(sortKeys(snapshot), null, 2)}\n`;
}

function printBreaking(report: ReturnType<typeof compareAllSnapshots>): void {
  console.error("\nBREAKING API changes inside an existing contract version:");
  for (const change of report.breaking) {
    console.error(
      `  - ${change.pluginId} v${change.version}${change.procedure ? `.${change.procedure}` : ""}: ${change.message}`,
    );
  }
  console.error(
    "\nA released contract version is frozen. Either keep the old shape, or serve the new\n" +
      "shape as a NEW version (set `apiVersion` on the plugin metadata / register a second\n" +
      "router) and keep the old one during the deprecation window. See\n" +
      "docs/src/content/docs/developer-guide/architecture/api-versioning.md.",
  );
}

function readReleaseVersion(): string {
  const raw = JSON.parse(
    readFileSync(path.join(ROOT, "core", "release", "package.json"), "utf8"),
  ) as { version?: unknown };
  if (typeof raw.version !== "string") {
    throw new TypeError("core/release/package.json has no version");
  }
  return raw.version;
}

async function main(): Promise<void> {
  const live = await buildLiveSnapshots();
  const deprecatedInV1 = findDeprecatedInFirstRelease({
    snapshots: live,
    releaseVersion: readReleaseVersion(),
  });
  if (deprecatedInV1.length > 0) {
    console.error("Deprecated procedures in a v1 contract (1.0.0 must ship none):");
    for (const message of deprecatedInV1) console.error(`  - ${message}`);
    process.exit(1);
  }
  const committed = readCommitted();
  const report = compareAllSnapshots({ committed, live });

  let failed = false;
  if (BASE_REF) {
    const baseSnapshots = readAtRef(BASE_REF);
    if (baseSnapshots.length === 0) {
      // No snapshots at the base ref (the first release that introduces them): the
      // working tree becomes the new baseline, so there is nothing to compare.
      console.log(`No api-snapshots at ${BASE_REF}: treating the current snapshots as the new baseline.`);
    }
    const baseReport = compareAllSnapshots({ committed: baseSnapshots, live: committed });
    if (baseReport.breaking.length > 0 || baseReport.vanished.length > 0) {
      console.error(`Snapshots changed vs ${BASE_REF} in a breaking way:`);
      printBreaking(baseReport);
      for (const file of baseReport.vanished) {
        console.error(`  - ${file} was removed without a higher version replacing it`);
      }
      failed = true;
    }
  }

  if (report.breaking.length > 0) {
    printBreaking(report);
    if (!(WRITE && ACCEPT_BREAKING)) failed = true;
  }
  for (const file of report.vanished) {
    console.error(`${file}: version no longer served and no higher version exists`);
    if (!(WRITE && ACCEPT_BREAKING)) failed = true;
  }

  if (WRITE) {
    if (failed) process.exit(1);
    mkdirSync(SNAPSHOT_DIR, { recursive: true });
    let written = 0;
    for (const snapshot of live) {
      const file = path.join(SNAPSHOT_DIR, snapshotFileName(snapshot));
      const content = serialize(snapshot);
      if (existsSync(file) && readFileSync(file, "utf8") === content) continue;
      writeFileSync(file, content);
      written++;
    }
    console.log(`api-snapshots: ${live.length} contract versions, ${written} written.`);
    return;
  }

  if (report.missing.length > 0 || report.drifted.length > 0) {
    for (const file of [...report.missing, ...report.drifted]) {
      console.error(`api-snapshots/${file} is ${report.missing.includes(file) ? "missing" : "out of date"}`);
    }
    console.error("\nRun `bun run generate:api-snapshots` and commit the result (additive changes only).");
    failed = true;
  }
  if (failed) process.exit(1);
  console.log(`API stability OK (${live.length} contract versions match api-snapshots/).`);
}

await main();
