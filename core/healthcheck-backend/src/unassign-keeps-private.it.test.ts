/**
 * Integration test (real Postgres): before a check is unassigned, the access
 * layer is told which systems it keeps, so a check that is private only through
 * its last system stays private.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { HealthCheckService } from "./service";
import { setBeforeLinksChangeHook } from "./links-changed";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const CONFIG_ID = "00000000-0000-4000-8000-0000000000e2";

/** Runs the callers of one key one after the other, like the database lock. */
function serialLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    withXactLock: <T,>({ fn }: { key: string; fn: () => Promise<T> }): Promise<T> => {
      const run = tail.then(fn);
      tail = run.catch(() => {});
      return run;
    },
  };
}

describe.skipIf(!isIntegrationEnabled())("unassigning a check (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: HealthCheckService;
  /** The announced edits, with the systems still stored at that moment. */
  let announced: Array<{ keeps: readonly string[]; stored: string[] }>;

  const stored = async () =>
    (await service.listSystemIdsByConfiguration([CONFIG_ID])).get(CONFIG_ID) ?? [];

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'API', 'healthcheck-http.http', '{}'::jsonb, 60)`,
      [CONFIG_ID],
    );
  });
  afterAll(() => testDb?.dispose());
  beforeEach(async () => {
    service = new HealthCheckService(
      testDb.db,
      { getStrategy: () => undefined } as never,
      { getCollector: () => undefined } as never,
      undefined,
      undefined,
      { advisoryLock: serialLock() } as never,
    );
    announced = [];
    setBeforeLinksChangeHook(async ({ parentIds }) => {
      announced.push({ keeps: parentIds, stored: await stored() });
    });
    for (const systemId of ["S1", "S2"]) {
      await service.associateSystem({ systemId, configurationId: CONFIG_ID });
    }
  });
  afterEach(() => setBeforeLinksChangeHook(undefined));

  it("announces what is left while the assignment is still stored", async () => {
    await service.disassociateSystem("S1", CONFIG_ID);
    await service.disassociateSystem("S2", CONFIG_ID);
    expect(announced).toEqual([
      { keeps: ["S2"], stored: ["S1", "S2"] },
      { keeps: [], stored: ["S2"] },
    ]);
    expect(await stored()).toEqual([]);
    // Already unassigned: nothing is detached.
    await service.disassociateSystem("S2", CONFIG_ID);
    expect(announced).toHaveLength(2);
  });

  it("two unassigns at once still notice that no system is left", async () => {
    await Promise.all([
      service.disassociateSystem("S1", CONFIG_ID),
      service.disassociateSystem("S2", CONFIG_ID),
    ]);
    expect(announced.filter(({ keeps }) => keeps.length === 0)).toHaveLength(1);
  });

  it("stays assigned when the access layer cannot store the privacy", async () => {
    setBeforeLinksChangeHook(async () => {
      throw new Error("auth is unreachable");
    });
    await expect(service.disassociateSystem("S1", CONFIG_ID)).rejects.toThrow(
      "auth is unreachable",
    );
    expect((await stored()).toSorted()).toEqual(["S1", "S2"]);
  });
});
