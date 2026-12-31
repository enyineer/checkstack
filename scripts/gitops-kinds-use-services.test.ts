import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a GitOps kind writes through its domain's SERVICE, never through raw
 * table writes.
 *
 * A GitOps apply/delete that writes the tables directly skips everything the
 * RPC router's write does (entity tombstones and cross-plugin cleanup,
 * notification resources, hooks and triggers, cache invalidation, recomputes,
 * broadcasts, validation). That drift shipped for catalog systems, health
 * check assignments, SLOs, automations and satellites. Each owning plugin now
 * has a shared write service used by BOTH paths, and a `*-gitops-parity.test.ts`
 * that drives the router and the GitOps kind with the same fakes and compares
 * the side effects. This test keeps new kinds honest: a file that registers or
 * defines a GitOps kind may not
 *
 * - call `insert` / `update` / `delete` on a database handle, or
 * - import a plugin's drizzle `schema` module as a value (types are fine).
 */

const ROOT = join(import.meta.dir, "..");

/** Files that register or define a GitOps kind or kind extension. */
const KIND_MARKERS = [
  /\bkindRegistry\s*\.\s*register(KindExtension)?\s*\(/,
  /\bEntityKind(Extension)?Definition\s*</,
];

const RAW_WRITE =
  /\b(?:db|database|tx|typedDb|getDb\(\)|trx)\s*\.\s*(?:insert|update|delete)\s*\(/;
const SCHEMA_VALUE_IMPORT =
  /^import\s+(?!type\b)[^;]*?from\s+["'](?:\.{1,2}\/)+(?:[\w-]+\/)*schema["']/m;

/** The registry itself (gitops-backend / gitops-common) defines, not registers. */
const PLATFORM = /^core\/gitops-(backend|common)\//;

function kindFiles(): string[] {
  const files: string[] = [];
  for (const pattern of ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"]) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      if (/\.(test|it\.test|test-fakes)\.ts$/.test(file)) continue;
      if (file.includes("/generated/")) continue;
      if (PLATFORM.test(file)) continue;
      const source = readFileSync(join(ROOT, file), "utf8");
      if (KIND_MARKERS.some((marker) => marker.test(source))) files.push(file);
    }
  }
  return files.toSorted();
}

describe("GitOps kinds write through their domain service", () => {
  const files = kindFiles();

  it("finds every kind file", () => {
    // A sanity floor: catalog, healthcheck, slo, satellite, automation,
    // dependency and anomaly all register kinds.
    for (const plugin of [
      "catalog",
      "healthcheck",
      "slo",
      "satellite",
      "automation",
      "dependency",
      "anomaly",
    ]) {
      expect(files.some((file) => file.startsWith(`core/${plugin}-backend/`))).toBe(true);
    }
  });

  it("no kind file writes tables directly or imports a drizzle schema as a value", () => {
    const offenders = files.flatMap((file) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      const problems: string[] = [];
      const write = RAW_WRITE.exec(source);
      if (write) problems.push(`${file}: raw table write "${write[0]}"`);
      if (SCHEMA_VALUE_IMPORT.test(source)) {
        problems.push(`${file}: imports a drizzle schema module as a value`);
      }
      return problems;
    });
    expect(offenders).toEqual([]);
  });

  it("the pattern catches a raw write (self-test)", () => {
    expect(RAW_WRITE.test("await db.insert(automations).values(row)")).toBe(true);
    expect(RAW_WRITE.test("await getDb().delete(systems)")).toBe(true);
    expect(SCHEMA_VALUE_IMPORT.test('import * as schema from "./schema";')).toBe(true);
    expect(SCHEMA_VALUE_IMPORT.test('import type * as schema from "./schema";')).toBe(false);
  });
});
