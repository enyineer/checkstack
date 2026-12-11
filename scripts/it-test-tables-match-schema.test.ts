/**
 * Guard: integration tests (`*.it.test.ts`) must build their package's tables
 * from the REAL migrations (`withTestDb` from `@checkstack/test-utils-backend`),
 * never from a hand-written `CREATE TABLE`. Drizzle selects and inserts EVERY
 * declared column, so a hand-written copy of a schema table goes stale the
 * moment a migration adds a column (the automation run `subject` and artifact
 * `key` / `lifecycle_entity` columns did exactly that) and the test then fails
 * only in the integration lane on CI. This unit test catches it without a
 * database: it fails when an it.test.ts hand-writes `CREATE TABLE` for a table
 * that the SAME package's `src/schema.ts` declares.
 *
 * Ad-hoc fixture tables that no schema declares (a test entity table, a
 * scratch table for generic infra) are fine. A test that deliberately builds an
 * OLDER table shape (to exercise a data migration) is listed in
 * LEGACY_SHAPE_TESTS with the reason.
 */
import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

/** Test files that intentionally hand-write a schema table's (older) shape. */
const LEGACY_SHAPE_TESTS: Record<string, string> = {
  "core/auth-backend/src/access-model-migration.it.test.ts":
    "builds the pre-1.0 access tables to test the access-model data migration",
  "core/backend/src/utils/online-index-builds.it.test.ts":
    "creates ad-hoc tables to exercise online index builds, not a plugin schema",
  "core/healthcheck-backend/src/recovery-seconds-migration.it.test.ts":
    "builds the pre-0025 assignment columns to test the minSuccessCount -> recovery time data migration",
  "core/healthcheck-backend/src/assertion-v2-migration.it.test.ts":
    "builds the pre-0026 collectors column to test the assertion model v2 data migration",
};

interface HandTable {
  table: string;
  columns: Set<string>;
}

/**
 * Extract hand-written `CREATE TABLE` blocks and their column names. Matches a
 * schema-qualified (`"${SCHEMA}".name`, `"${SCHEMA2}"."name"`) or unqualified
 * (`"name"`, `name`) table; a fully interpolated name (`${TABLE}`) cannot be
 * resolved statically and is skipped.
 */
export function parseHandTables({ source }: { source: string }): HandTable[] {
  const out: HandTable[] = [];
  const marker =
    /CREATE TABLE (?:IF NOT EXISTS )?(?:"?\$\{\w+\}"?\.)?"?(\w+)"?\s*\(/g;
  for (const match of source.matchAll(marker)) {
    const start = (match.index ?? 0) + match[0].length;
    // Walk to the matching close paren.
    let depth = 1;
    let end = start;
    while (end < source.length && depth > 0) {
      if (source[end] === "(") depth++;
      else if (source[end] === ")") depth--;
      end++;
    }
    const body = source.slice(start, end - 1);
    const columns = new Set<string>();
    let level = 0;
    let current = "";
    const parts: string[] = [];
    for (const ch of body) {
      if (ch === "(") level++;
      if (ch === ")") level--;
      if (ch === "," && level === 0) {
        parts.push(current);
        current = "";
      } else current += ch;
    }
    parts.push(current);
    for (const part of parts) {
      const first = part.trim().split(/\s/)[0]?.replaceAll('"', "") ?? "";
      if (!first) continue;
      if (/^(primary|unique|constraint|foreign|check)$/i.test(first)) continue;
      columns.add(first);
    }
    out.push({ table: match[1] ?? "", columns });
  }
  return out;
}

/** The hand-written tables that the package's Drizzle schema also declares. */
export function findHandWrittenSchemaTables({
  handTables,
  schemaTables,
}: {
  handTables: HandTable[];
  schemaTables: ReadonlySet<string>;
}): string[] {
  return [
    ...new Set(
      handTables
        .map(({ table }) => table)
        .filter((table) => schemaTables.has(table)),
    ),
  ].toSorted();
}

/**
 * Read a Drizzle table's SQL name through Drizzle's public well-known symbol,
 * so this root script needs no drizzle-orm dependency.
 */
function readDrizzleTableName({ value }: { value: unknown }): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const name = (value as Record<symbol, unknown>)[Symbol.for("drizzle:Name")];
  return typeof name === "string" ? name : undefined;
}

async function schemaTableNames({
  pkgDir,
}: {
  pkgDir: string;
}): Promise<Set<string>> {
  const tables = new Set<string>();
  const schemaPath = path.join(ROOT, pkgDir, "src/schema.ts");
  if (!existsSync(schemaPath)) return tables;
  const mod = (await import(schemaPath)) as Record<string, unknown>;
  for (const value of Object.values(mod)) {
    const name = readDrizzleTableName({ value });
    if (name) tables.add(name);
  }
  return tables;
}

describe("parseHandTables", () => {
  it("reads columns and skips table constraints", () => {
    const source =
      'CREATE TABLE "${SCHEMA}".t (\n id text PRIMARY KEY,\n n numeric(10, 2),\n "x" jsonb,\n PRIMARY KEY (id, n)\n)';
    expect(parseHandTables({ source })).toEqual([
      { table: "t", columns: new Set(["id", "n", "x"]) },
    ]);
  });

  it("matches qualified, quoted and unqualified names and skips interpolated ones", () => {
    const source = [
      'CREATE TABLE "${SCHEMA2}"."a" (id text)',
      'CREATE TABLE IF NOT EXISTS "b" (id text)',
      "CREATE TABLE c (id text)",
      "CREATE TABLE IF NOT EXISTS ${DEDUP_TABLE} (id text)",
    ].join("\n");
    expect(parseHandTables({ source }).map(({ table }) => table)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

describe("findHandWrittenSchemaTables", () => {
  it("flags only tables the package schema declares", () => {
    const handTables = parseHandTables({
      source:
        'CREATE TABLE "${SCHEMA}".runs (id text)\nCREATE TABLE it_entities (id text)\nCREATE TABLE runs (id text)',
    });
    expect(
      findHandWrittenSchemaTables({
        handTables,
        schemaTables: new Set(["runs", "steps"]),
      }),
    ).toEqual(["runs"]);
  });
});

describe("LEGACY_SHAPE_TESTS", () => {
  it("lists only existing files, each with a reason", () => {
    for (const [file, reason] of Object.entries(LEGACY_SHAPE_TESTS)) {
      expect(existsSync(path.join(ROOT, file))).toBe(true);
      expect(reason.length).toBeGreaterThan(0);
    }
  });
});

describe("integration tests build schema tables from the real migrations", () => {
  const files = [
    ...new Glob("{core,plugins}/*/src/**/*.it.test.ts").scanSync({ cwd: ROOT }),
  ].toSorted();

  for (const file of files) {
    if (LEGACY_SHAPE_TESTS[file]) continue;
    const source = readFileSync(path.join(ROOT, file), "utf8");
    const handTables = parseHandTables({ source });
    if (handTables.length === 0) continue;
    const pkgDir = file.split("/").slice(0, 2).join("/");

    it(file, async () => {
      const handWritten = findHandWrittenSchemaTables({
        handTables,
        schemaTables: await schemaTableNames({ pkgDir }),
      });
      // Use withTestDb({ schema, migrationsFolder }) instead of hand DDL.
      expect(handWritten).toEqual([]);
    });
  }
});
