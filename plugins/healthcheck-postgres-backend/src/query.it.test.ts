import { afterAll, beforeAll, expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { Client } from "pg";
import { QueryCollector, queryResultContract } from "./query-collector";
import { PostgresHealthCheckStrategy } from "./strategy";

// Real PostgreSQL 16 from docker-compose-it.yml, driven through the REAL
// strategy (pg client) and the REAL query collector.
//
// Contract decisions (healthcheck-collectors.md):
// - 0 rows / N rows are COMPLETED queries: `rowCount` is an assertable metric.
// - A SQL error (syntax, missing relation) prevents getting a result: the
//   transport client reports `error`; the collector forwards it, success=false.
// - Wrong password / unknown database / unreachable port: createClient rejects.
// - TLS: the it-stack server runs with `ssl = off`, so a TLS handshake cannot
//   complete; `ssl: true` is therefore a transport failure (pinned below).

const { host, port, user, password, database } = itServices.postgres;
const TABLE = `it_hc_${process.pid}_${Date.now().toString(36)}`;

const baseConfig = { host, port, database, user, password, timeout: 5000 };

async function run({
  query,
  config = {},
}: {
  query: string;
  config?: Record<string, unknown>;
}) {
  const connected = await new PostgresHealthCheckStrategy().createClient({ config: {
    ...baseConfig,
    ...config,
  } });
  try {
    return await new QueryCollector().execute({
      config: { query },
      client: connected.client,
      pluginId: "healthcheck-postgres",
    });
  } finally {
    connected.close();
  }
}

function verdictOf({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

describeItService("postgres", "postgres strategy + query collector", () => {
  let admin: Client;

  beforeAll(async () => {
    admin = new Client({ host, port, user, password, database });
    await admin.connect();
    await admin.query(`CREATE TABLE "${TABLE}" (id int PRIMARY KEY, name text)`);
    await admin.query(`INSERT INTO "${TABLE}" VALUES (1, 'alpha'), (2, 'beta'), (3, 'gamma')`);
  });

  afterAll(async () => {
    await admin.query(`DROP TABLE IF EXISTS "${TABLE}"`);
    await admin.end();
  });

  it("SELECT 1 completes with rowCount 1, success true and the row values exposed", async () => {
    const out = await run({ query: "SELECT 1 AS one" });
    expect(out.error).toBeUndefined();
    expect(out.result.success).toBe(true);
    expect(out.result.rowCount).toBe(1);
    expect(JSON.parse(out.result.rows ?? "[]")).toEqual([{ one: 1 }]);
  });

  it("a query returning several rows exposes rowCount and the rows", async () => {
    const out = await run({ query: `SELECT id, name FROM "${TABLE}" ORDER BY id` });
    expect(out.error).toBeUndefined();
    expect(out.result.rowCount).toBe(3);
    expect(JSON.parse(out.result.rows ?? "[]")).toEqual([
      { id: 1, name: "alpha" },
      { id: 2, name: "beta" },
      { id: 3, name: "gamma" },
    ]);
  });

  it("a query returning 0 rows is a COMPLETED probe (no error) and 'rowCount equals 0' passes", async () => {
    const out = await run({ query: `SELECT id FROM "${TABLE}" WHERE id > 100` });
    expect(out.error).toBeUndefined();
    expect(out.result.success).toBe(true);
    expect(out.result.rowCount).toBe(0);
    expect(out.result.rows).toBeUndefined();
    expect(
      verdictOf({
        rules: [{ field: "rowCount", operator: "equals", value: 0 }],
        result: out.result,
      }),
    ).toBe("healthy");
    expect(
      verdictOf({
        rules: [{ field: "rowCount", operator: "greaterThan", value: 0 }],
        result: out.result,
      }),
    ).not.toBe("healthy");
  });

  it("the result contract's assertable fields are all present on a successful run", async () => {
    const out = await run({ query: `SELECT * FROM "${TABLE}"` });
    for (const field of Object.keys(queryResultContract.assertable)) {
      expect(out.result).toHaveProperty(field);
    }
  });

  it("a SQL syntax error is a protocol-level error: error set, success false", async () => {
    const out = await run({ query: "SELEKT nonsense" });
    expect(out.result.success).toBe(false);
    expect(out.result.rowCount).toBe(0);
    expect(out.error).toMatch(/syntax error/i);
  });

  it("a query against a missing relation sets error", async () => {
    const out = await run({ query: "SELECT * FROM it_table_that_does_not_exist" });
    expect(out.result.success).toBe(false);
    expect(out.error).toMatch(/does not exist/i);
  });

  it("a wrong password rejects createClient (transport failure)", async () => {
    await expect(run({ query: "SELECT 1", config: { password: "wrong-password" } })).rejects.toThrow(
      /password authentication failed/i,
    );
  });

  it("an unknown database rejects createClient", async () => {
    await expect(run({ query: "SELECT 1", config: { database: "no_such_db" } })).rejects.toThrow(
      /does not exist/i,
    );
  });

  it("an unreachable port rejects createClient quickly", async () => {
    const closedPort = await freePort();
    const started = Date.now();
    await expect(
      run({ query: "SELECT 1", config: { port: closedPort, timeout: 2000 } }),
    ).rejects.toThrow(/ECONNREFUSED|connect/i);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("a query slower than the check timeout fails with an error instead of hanging", async () => {
    const started = Date.now();
    const out = await run({ query: "SELECT pg_sleep(5)", config: { timeout: 1000 } });
    expect(out.result.success).toBe(false);
    expect(out.error).toBeDefined();
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("ssl: true against a server with ssl = off cannot complete the handshake (transport failure)", async () => {
    await expect(
      run({ query: "SELECT 1", config: { ssl: true, sslRejectUnauthorized: false } }),
    ).rejects.toThrow(/does not support SSL|ssl/i);
  });
});
