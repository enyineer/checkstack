/**
 * The failing-streak start against a REAL Postgres. `health_check_runs.timestamp`
 * is a zone-less `timestamp` holding UTC wall time; the raw `min(...)` aggregate
 * bypasses Drizzle's column mapping, so a reader that parses the string itself
 * reads it in the PROCESS time zone and shifts "since" by the zone offset
 * (a 1-minute-old failure rendered as "1h" in CET). This test pins the zone to
 * one that is NOT UTC so a regression is visible on any machine.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createFailingSinceReader, failingSinceKey } from "./failing-since";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "drizzle");
const CONFIG_ID = "00000000-0000-4000-8000-0000000000f1";

describe.skipIf(!isIntegrationEnabled())("failing-since reader (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let previousTz: string | undefined;

  beforeAll(async () => {
    previousTz = process.env.TZ;
    process.env.TZ = "Europe/Berlin";
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'tcp', 'healthcheck-tcp.tcp', '{}'::jsonb, 10)`,
      [CONFIG_ID],
    );
  });
  afterAll(async () => {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
    await testDb?.dispose();
  });

  it("returns the first failing run's real UTC instant, whatever the process time zone", async () => {
    const now = new Date();
    const firstFailure = new Date(now.getTime() - 90_000);
    const insert = (status: string, at: Date) =>
      testDb.pool.query(
        `INSERT INTO health_check_runs (configuration_id, system_id, status, timestamp)
         VALUES ($1, 'sys', $2, $3 AT TIME ZONE 'UTC')`,
        [CONFIG_ID, status, at.toISOString()],
      );
    await insert("healthy", new Date(now.getTime() - 120_000));
    await insert("unhealthy", firstFailure);
    await insert("unhealthy", new Date(now.getTime() - 40_000));

    const since = await createFailingSinceReader({ db: testDb.db }).readFailingSince({
      systemIds: ["sys"],
      configurationIds: [CONFIG_ID],
      now,
    });
    const iso = since.get(
      failingSinceKey({ systemId: "sys", configurationId: CONFIG_ID, environmentId: null }),
    );
    expect(iso).toBe(firstFailure.toISOString());
  });
});
