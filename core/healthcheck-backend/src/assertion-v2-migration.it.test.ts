/**
 * Integration test (real Postgres) for `drizzle/0026_abnormal_tag.sql` on
 * POPULATED data: every stored flat rule list moves to the assertion model v2
 * shape (ids, optional=false, severity=unhealthy, explicit expectedType,
 * match="every" for multi-value JSONPaths), v2 items are untouched, and the
 * statement is idempotent. Also creates the run-capture table.
 *
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { isIntegrationEnabled } from "@checkstack/test-utils-backend";
import {
  AssertionSetSchema,
  evaluateAssertionSet,
  needsLegacyComparison,
  readAssertionSet,
} from "@checkstack/common";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ?? "postgres://checkstack:checkstack@localhost:5432/checkstack";
const SCHEMA = `it_hc_assert_v2_${crypto.randomUUID().replaceAll("-", "")}`;

const PRE_0026_DDL = [
  `CREATE TABLE "health_check_configurations" (id uuid PRIMARY KEY, collectors jsonb)`,
  `CREATE TABLE "health_check_runs" (id uuid PRIMARY KEY)`,
];

const LEGACY_ID = "00000000-0000-4000-8000-000000000001";
const V2_ID = "00000000-0000-4000-8000-000000000002";
const NONE_ID = "00000000-0000-4000-8000-000000000003";

const legacyCollectors = [
  {
    id: "c1",
    collectorId: "healthcheck-http.request",
    config: {},
    assertions: [
      { field: "statusCode", operator: "equals", value: 200 },
      { field: "responseTimeMs", operator: "lessThan", value: 500 },
      { field: "body.$", jsonPath: "$.status", operator: "equals", value: "ok" },
      { field: "body", jsonPath: "$.items[*].state", operator: "equals", value: "up" },
      { field: "statusText", operator: "contains", value: "OK" },
      { field: "ok", operator: "equals", value: true },
    ],
  },
  { id: "c2", collectorId: "healthcheck-tcp.connect", config: {} },
];

const v2Collectors = [
  {
    id: "c1",
    collectorId: "healthcheck-http.request",
    config: {},
    assertions: [
      {
        kind: "group",
        id: "g1",
        mode: "any",
        severity: "degraded",
        rules: [{ id: "r1", field: "statusCode", operator: "equals", value: 200, expectedType: "number", optional: false }],
      },
      { id: "r2", field: "statusCode", operator: "lessThan", value: 500, expectedType: "number", optional: true, severity: "unhealthy" },
    ],
  },
];

describe.skipIf(!isIntegrationEnabled())("migration 0026: assertion model v2 (real Postgres)", () => {
  let admin: Pool;
  let pool: Pool;

  const collectorsOf = async (id: string) => {
    const result = await pool.query(`SELECT collectors FROM "health_check_configurations" WHERE id = $1`, [id]);
    return (result.rows[0] as { collectors: Array<Record<string, unknown>> | null }).collectors;
  };

  const runMigration = async () => {
    const file = readFileSync(resolve(migrationsFolder, "0026_abnormal_tag.sql"), "utf8");
    for (const statement of file.replaceAll('"public".', "").split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed === "") continue;
      // DDL runs once; the data UPDATE is re-run to prove idempotence.
      await pool.query(trimmed);
    }
  };

  beforeAll(async () => {
    admin = new Pool({ connectionString: PG_URL });
    await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
    pool = new Pool({ connectionString: PG_URL, options: `-c search_path=${SCHEMA}` });
    for (const statement of PRE_0026_DDL) await pool.query(statement);
    await pool.query(`INSERT INTO "health_check_configurations" VALUES ($1, $2), ($3, $4), ($5, NULL)`, [
      LEGACY_ID,
      JSON.stringify(legacyCollectors),
      V2_ID,
      JSON.stringify(v2Collectors),
      NONE_ID,
    ]);
    await runMigration();
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await admin?.end();
  });

  it("0029 keeps the comparison of every converted rule, and only of those", async () => {
    const file = readFileSync(resolve(migrationsFolder, "0029_legacy_rule_comparison.sql"), "utf8");
    const before = await collectorsOf(LEGACY_ID);
    // One converted rule a release-candidate user has edited since.
    const edited = structuredClone(before)!;
    (edited[0]!.assertions as Array<Record<string, unknown>>)[4]!.optional = true;
    await pool.query(`UPDATE "health_check_configurations" SET collectors = $1 WHERE id = $2`, [
      JSON.stringify(edited),
      LEGACY_ID,
    ]);
    const v2Before = await collectorsOf(V2_ID);
    await pool.query(file);
    const once = await collectorsOf(LEGACY_ID);
    await pool.query(file);
    expect(await collectorsOf(LEGACY_ID)).toEqual(once);
    const rules = once?.[0]?.assertions as Array<Record<string, unknown>>;
    expect(rules.map((rule) => rule.legacyComparison === true)).toEqual([true, true, true, true, false, true]);
    // The SQL and the code agree on which rules need it.
    for (const [index, rule] of legacyCollectors[0]!.assertions!.entries()) {
      if (index !== 4) expect(needsLegacyComparison({ rule })).toBe(true);
    }
    expect(await collectorsOf(V2_ID)).toEqual(v2Before);
    expect(await collectorsOf(NONE_ID)).toBeNull();
    // A response without the field: "is" still fails, as before.
    const evaluation = evaluateAssertionSet({ set: readAssertionSet(rules), result: { statusCode: 200 } });
    expect(evaluation.verdict).toBe("unhealthy");
    await pool.query(`UPDATE "health_check_configurations" SET collectors = $1 WHERE id = $2`, [
      JSON.stringify(before),
      LEGACY_ID,
    ]);
  });

  it("stamps every legacy rule with the v2 defaults", async () => {
    const collectors = await collectorsOf(LEGACY_ID);
    const rules = collectors?.[0]?.assertions as Array<Record<string, unknown>>;
    expect(rules).toHaveLength(6);
    for (const rule of rules) {
      expect(typeof rule.id).toBe("string");
      expect(rule.optional).toBe(false);
      expect(rule.severity).toBe("unhealthy");
    }
    expect(new Set(rules.map((rule) => rule.id)).size).toBe(6);
    expect(rules.map((rule) => rule.expectedType)).toEqual(["number", "number", "any", "any", "any", "boolean"]);
    expect(rules[2]?.field).toBe("body");
    expect(rules[3]?.match).toBe("every");
    expect(rules[2]?.match).toBeUndefined();
    // A collector without rules and the remaining entry keys are untouched.
    expect(collectors?.[1]).toEqual(legacyCollectors[1]!);
    expect(collectors?.[0]?.config).toEqual({});
  });

  it("produces a set the v2 schema accepts as stored, ids preserved", async () => {
    const rules = (await collectorsOf(LEGACY_ID))?.[0]?.assertions;
    const parsed = AssertionSetSchema.safeParse(rules);
    expect(parsed.success).toBe(true);
    const read = readAssertionSet(rules);
    expect(read.map((item) => item.id)).toEqual((rules as Array<{ id: string }>).map((rule) => rule.id));
    const evaluation = evaluateAssertionSet({
      set: read,
      result: {
        statusCode: 200,
        responseTimeMs: 120,
        body: JSON.stringify({ status: "ok", items: [{ state: "up" }, { state: "up" }] }),
        statusText: "OK",
        ok: true,
      },
    });
    expect(evaluation.verdict).toBe("healthy");
  });

  it("leaves v2 sets and NULL collectors untouched", async () => {
    expect(await collectorsOf(V2_ID)).toEqual(v2Collectors);
    expect(await collectorsOf(NONE_ID)).toBeNull();
  });

  it("is idempotent", async () => {
    const before = await collectorsOf(LEGACY_ID);
    const file = readFileSync(resolve(migrationsFolder, "0026_abnormal_tag.sql"), "utf8");
    const update = file.split("--> statement-breakpoint").find((statement) => statement.includes(`UPDATE "health_check_configurations"`));
    await pool.query(update!.trim());
    expect(await collectorsOf(LEGACY_ID)).toEqual(before);
  });
});
