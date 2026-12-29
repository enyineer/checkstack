import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a health-check configuration is written ONLY through
 * `config-mutations.ts`, which owns the registered-strategy / collector check
 * (`configuration-write-guard.ts`). A write that called the service directly
 * would again accept an unknown `strategyId` that schedules but never runs.
 *
 *  - only `service.ts` inserts into `health_check_configurations`;
 *  - only `config-mutations.ts` (and `service.ts` itself) calls the service's
 *    create / createAndAssign / update methods;
 *  - `config-mutations.ts` runs the guard in each of its three write methods.
 */

const SRC = import.meta.dir;
const SERVICE_WRITES =
  /\b(?:service|this)\.(createConfiguration|createAndAssign|updateConfigurationDetailed)\(/g;

async function sourceFiles(): Promise<Array<{ file: string; source: string }>> {
  const files: Array<{ file: string; source: string }> = [];
  for await (const file of new Glob("**/*.ts").scan(SRC)) {
    if (/\.test\.ts$|\.d\.ts$/.test(file)) continue;
    files.push({ file, source: readFileSync(join(SRC, file), "utf8") });
  }
  return files;
}

describe("health-check configuration write path", () => {
  test("only service.ts inserts configuration rows", async () => {
    const offenders = (await sourceFiles())
      .filter(
        ({ file, source }) =>
          file !== "service.ts" && /insert\(\s*(?:schema\.)?healthCheckConfigurations\s*\)/.test(source),
      )
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  test("only config-mutations.ts calls the service's configuration writes", async () => {
    const offenders: string[] = [];
    for (const { file, source } of await sourceFiles()) {
      if (file === "service.ts" || file === "config-mutations.ts") continue;
      if (file.startsWith("ai/")) continue; // AI tools call the RPC client, not the service
      for (const match of source.matchAll(SERVICE_WRITES)) {
        offenders.push(`${file}: ${match[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("config-mutations.ts checks registered ids in create, createAndAssign and update", () => {
    const source = readFileSync(join(SRC, "config-mutations.ts"), "utf8");
    expect(source.match(/assertCreatable\(\{/g)?.length).toBe(2);
    expect(source).toContain("assertUpdateReferencesRegistered({");
    // Once for both creates (assertCreatable), once for the update.
    expect(source.match(/assertAllowedHostsListed\(\{/g)?.length).toBe(2);
  });
});
