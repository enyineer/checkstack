/**
 * Who executes a run, against a REAL Postgres: the lease and the claim of a
 * dwell timer are decided by single statements, which a fake cannot prove.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createDwellStore } from "./dwell-store";
import { createRunStore } from "./run-state";
import { createRunStateStore } from "./run-state-store";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../..", "drizzle");
const ago = (ms: number) => new Date(Date.now() - ms);

let testDb: TestDb<typeof schema>;

describe.skipIf(!isIntegrationEnabled())("run ownership", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.pool.query(
      `INSERT INTO automations (id, name, definition) VALUES ('a', 'a', '{}')`,
    );
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.db.delete(schema.automationRuns);
  });

  const start = async ({ dwellId }: { dwellId?: string } = {}) => {
    const runs = createRunStore(testDb.db);
    const runId = await runs.createRun({
      automationId: "a",
      triggerId: "t",
      triggerEventId: "e",
      triggerPayload: {},
      contextKey: null,
      dwellId,
      initialState: { scopeSnapshot: {}, owner: "first" },
    });
    return { runId, runs, states: createRunStateStore(testDb.db) };
  };
  const checkpoint = { scopeSnapshot: { step: 1 }, iterationScopes: { "0/repeat/1": { i: 1 } } };

  it("does not see a new run as stalled when the database is west of UTC", async () => {
    const west = testDb.openPool({ max: 1 });
    await west.pool.query(`SET TIME ZONE 'America/New_York'`);
    const runId = await createRunStore(west.db).createRun({
      automationId: "a",
      triggerId: "t",
      triggerEventId: "e",
      triggerPayload: {},
      contextKey: null,
      initialState: { scopeSnapshot: {}, owner: "first" },
    });
    const stalled = await createRunStateStore(west.db).findStalledRunIds(ago(60_000));
    expect(stalled).not.toContain(runId);
  });

  it("keeps a run with its execution while that is alive", async () => {
    const { runId, states } = await start();
    const claim = { runId, status: "running", staleBefore: ago(60_000) } as const;
    expect(await states.claim({ ...claim, owner: "second" })).toBe(false);
    expect(await states.checkpoint({ runId, owner: "first", ...checkpoint })).toBe(true);
    expect(await states.checkpoint({ runId, owner: "second", ...checkpoint })).toBe(false);
    expect(await states.load(runId)).toMatchObject({ ...checkpoint, owner: "first" });
  });

  it("gives a dead execution's run to exactly one other, which locks the first out", async () => {
    const { runId, states } = await start();
    await testDb.db.update(schema.automationRunState).set({ lastHeartbeatAt: ago(120_000) });
    const claims = await Promise.all(
      ["b", "c", "d"].map((owner) =>
        states.claim({ runId, owner, status: "running", staleBefore: ago(60_000) }),
      ),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await states.renew({ runId, owner: "first" })).toBe(false);
  });

  it("wakes a waiting run once", async () => {
    const { runId, runs, states } = await start();
    await runs.updateRunStatus(runId, "waiting");
    const claim = { runId, status: "waiting", staleBefore: ago(60_000) } as const;
    expect(await states.claim({ ...claim, owner: "b" })).toBe(false);
    await states.release({ runId, owner: "first" });
    const claims = await Promise.all(
      ["b", "c", "d"].map((owner) => states.claim({ ...claim, owner })),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("does not bring the state of a canceled run back", async () => {
    const { runId, states } = await start();
    await states.clear(runId);
    expect(await states.checkpoint({ runId, owner: "first", ...checkpoint })).toBe(false);
    expect(await states.renew({ runId, owner: "first" })).toBe(false);
    expect(await states.load(runId)).toBeUndefined();
  });

  it("starts one run for a dwell timer, however many fire it", async () => {
    const { id: dwellId } = await createDwellStore(testDb.db).arm({
      automationId: "a",
      triggerId: "t",
      eventId: "e",
      contextKey: "s1",
      armedStatus: "degraded",
      payloadSnapshot: {},
      actorSnapshot: { kind: "system" },
      fireAt: new Date(),
    });
    const fired = await Promise.allSettled([start({ dwellId }), start({ dwellId })]);
    expect(fired.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(await testDb.db.select().from(schema.automationRuns)).toHaveLength(1);
    expect(await testDb.db.select().from(schema.automationDwellTimers)).toHaveLength(0);
  });
});
