/**
 * Guard for a bug class found in CI: an integration test that uses `pg`
 * (node-postgres) pools on a throwaway database (directly, or through withTestDb) and then drops it with a raw
 * `DROP DATABASE ... WITH (FORCE)`. A pool that has just been ended can still
 * hold a closing socket; FORCE kills that backend and the client emits a 57P01
 * error after the pool removed its listener. Bun reports it as an unhandled
 * error and the whole integration run fails, even with every test passing.
 *
 * Such files must use `dropTestDatabase` from `@checkstack/test-utils-backend`,
 * which waits for the sessions to go before it drops. Files on Bun's `SQL`
 * client, or that drop a database used only by a separate process, are not
 * affected and are not matched.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");

const USES_PG = /from\s+["']pg["']|\bwithTestDb\(|\bopenExistingTestSchema\(/;
const RAW_FORCE_DROP = /DROP DATABASE.{0,120}?WITH \(FORCE\)/;

function offenders(): string[] {
  const found: string[] = [];
  for (const pattern of [
    "core/*/src/**/*.it.test.ts",
    "plugins/*/src/**/*.it.test.ts",
  ]) {
    for (const file of new Glob(pattern).scanSync({ cwd: root })) {
      const text = readFileSync(path.join(root, file), "utf8");
      if (USES_PG.test(text) && RAW_FORCE_DROP.test(text)) found.push(file);
    }
  }
  return found.sort();
}

describe("test database drop guard", () => {
  test("pg-based integration tests drop throwaway databases with dropTestDatabase", () => {
    expect(offenders()).toEqual([]);
  });

  test("the guard pattern matches a raw force drop", () => {
    expect(
      RAW_FORCE_DROP.test('`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`'),
    ).toBe(true);
  });
});
