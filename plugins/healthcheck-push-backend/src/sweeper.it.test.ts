/**
 * Integration test against a REAL Postgres: the missed-window claim is a single
 * atomic statement, so any number of sweepers (modeled as independent pools,
 * i.e. pods) produce exactly ONE missed run per deadline, and no plaintext
 * token is ever stored. A mocked database cannot prove either.
 *
 * Gated on CHECKSTACK_IT like the other *.it.test.ts files.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import path from "node:path";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createEndpointStore } from "./endpoint-store";
import { sweepMissedPings } from "./sweeper";
import { createFakeRecorder } from "./test-support";
import { mintPushToken } from "./token";
import * as schema from "./schema";

const logger = createMockLogger() as never;
const slice = (n: number) => ({
  configurationId: `cfg-${n}`,
  systemId: `sys-${n}`,
  environmentId: null,
});

describe.skipIf(!isIntegrationEnabled())("push endpoints (shared Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: path.resolve(import.meta.dir, "../drizzle"),
    });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("stores only the SHA-256 hash of a token, never the token", async () => {
    const store = createEndpointStore({ db: testDb.db });
    const minted = mintPushToken();
    await store.create({ slice: slice(1), tokenHash: minted.tokenHash, deadline: new Date(Date.now() + 60_000) });

    const dump = await testDb.pool.query("SELECT row_to_json(e)::text AS row FROM push_endpoints e");
    for (const row of dump.rows as Array<{ row: string }>) {
      expect(row.row).not.toContain(minted.token);
    }
    const found = await store.findByTokenHash({ tokenHash: minted.tokenHash });
    expect(found?.configurationId).toBe("cfg-1");
    // The lookup key is unique, so a second endpoint cannot share it.
    expect(
      await store.create({ slice: slice(2), tokenHash: minted.tokenHash, deadline: new Date() }),
    ).toBe(false);
    expect((await store.findByTokenHash({ tokenHash: minted.tokenHash }))?.configurationId).toBe("cfg-1");
  });

  it("one endpoint per slice, and the env-less slice counts as one value", async () => {
    const store = createEndpointStore({ db: testDb.db });
    const s = slice(10);
    expect(await store.create({ slice: s, tokenHash: mintPushToken().tokenHash, deadline: new Date() })).toBe(true);
    expect(await store.create({ slice: s, tokenHash: mintPushToken().tokenHash, deadline: new Date() })).toBe(false);
    expect(
      await store.create({ slice: { ...s, environmentId: "prod" }, tokenHash: mintPushToken().tokenHash, deadline: new Date() }),
    ).toBe(true);
  });

  it("rotating replaces the token: the old one no longer resolves", async () => {
    const store = createEndpointStore({ db: testDb.db });
    const s = slice(20);
    const first = mintPushToken();
    await store.create({ slice: s, tokenHash: first.tokenHash, deadline: new Date() });
    const second = mintPushToken();
    expect(await store.rotate({ slice: s, tokenHash: second.tokenHash })).toBe(true);
    expect(await store.findByTokenHash({ tokenHash: first.tokenHash })).toBeUndefined();
    expect((await store.findByTokenHash({ tokenHash: second.tokenHash }))?.configurationId).toBe("cfg-20");
  });

  it("two concurrent sweepers on separate pools produce exactly one missed run per deadline", async () => {
    // Fresh schema state for a clean count.
    await testDb.pool.query("DELETE FROM push_endpoints");
    const store = createEndpointStore({ db: testDb.db });
    const overdue = new Date(Date.now() - 60 * 60_000);
    const ENDPOINTS = 40;
    for (let n = 100; n < 100 + ENDPOINTS; n++) {
      await store.create({ slice: slice(n), tokenHash: mintPushToken().tokenHash, deadline: overdue });
    }
    // A not-yet-due endpoint must be left alone.
    await store.create({
      slice: slice(999),
      tokenHash: mintPushToken().tokenHash,
      deadline: new Date(Date.now() + 3_600_000),
    });

    const podA = testDb.openPool({ max: 4 });
    const podB = testDb.openPool({ max: 4 });
    const podC = testDb.openPool({ max: 4 });
    const recorder = createFakeRecorder();

    await Promise.all(
      [podA, podB, podC].map((pod) =>
        sweepMissedPings({ store: createEndpointStore({ db: pod.db }), recorder, logger }),
      ),
    );

    // Exactly one miss per overdue endpoint, never more, and not the future one.
    expect(recorder.missed).toHaveLength(ENDPOINTS);
    const ids = recorder.missed.map((m) => m.slice.configurationId);
    expect(new Set(ids).size).toBe(ENDPOINTS);
    expect(ids).not.toContain("cfg-999");
    // Stamped at the deadline, not at sweep time.
    for (const miss of recorder.missed) expect(miss.deadline.getTime()).toBe(overdue.getTime());

    // The deadlines advanced into the future: sweeping again records nothing.
    const again = await sweepMissedPings({ store, recorder, logger });
    expect(again.recorded).toBe(0);
    expect(recorder.missed).toHaveLength(ENDPOINTS);
  });

  it("a ping that lands first wins: the sweeper's compare-and-set leaves its deadline alone", async () => {
    const store = createEndpointStore({ db: testDb.db });
    const s = slice(2000);
    const token = mintPushToken();
    const overdue = new Date(Date.now() - 60_000);
    await store.create({ slice: s, tokenHash: token.tokenHash, deadline: overdue });
    const [claimed] = (await store.claimDue({ limit: 500 })).filter((c) => c.slice.configurationId === "cfg-2000");
    expect(claimed).toBeDefined();

    // The job's ping arrives between claim and advance.
    const fresh = new Date(Date.now() + 3_600_000);
    const row = await store.find({ slice: s });
    await store.applyFinish({
      id: row!.id,
      observation: { status: "ok", receivedAt: new Date().toISOString() },
      at: new Date(),
      nextDeadline: fresh,
    });
    await store.advanceAfterMiss({
      id: claimed!.id,
      fromDeadline: claimed!.deadline,
      nextDeadline: new Date(Date.now() + 120_000),
    });
    expect((await store.find({ slice: s }))?.nextDeadline?.getTime()).toBe(fresh.getTime());
  });

  it("a given-back claim is claimed again by the next sweep", async () => {
    const store = createEndpointStore({ db: testDb.db });
    const s = slice(3000);
    await store.create({ slice: s, tokenHash: mintPushToken().tokenHash, deadline: new Date(Date.now() - 60_000) });
    const first = (await store.claimDue({ limit: 500 })).filter((c) => c.slice.configurationId === "cfg-3000");
    expect(first).toHaveLength(1);
    // Still claimed: a second sweep does not see it.
    expect((await store.claimDue({ limit: 500 })).filter((c) => c.slice.configurationId === "cfg-3000")).toHaveLength(0);
    await store.unclaim({ id: first[0]!.id, deadline: first[0]!.deadline });
    expect((await store.claimDue({ limit: 500 })).filter((c) => c.slice.configurationId === "cfg-3000")).toHaveLength(1);
  });

  it("a claim whose pod died before recording is reclaimed after the lease, and records once", async () => {
    await testDb.pool.query("DELETE FROM push_endpoints");
    const store = createEndpointStore({ db: testDb.db });
    await store.create({
      slice: slice(4000),
      tokenHash: mintPushToken().tokenHash,
      deadline: new Date(Date.now() - 60_000),
    });
    // Pod A claims, then dies: nothing is recorded, nothing advanced.
    expect(await store.claimDue({ limit: 10 })).toHaveLength(1);
    // Inside the lease the claim is still exclusive.
    expect(await store.claimDue({ limit: 10 })).toHaveLength(0);

    // Past the lease another pod takes the window over and records it.
    await testDb.pool.query("UPDATE push_endpoints SET claimed_at = claimed_at - interval '10 minutes'");
    const recorder = createFakeRecorder();
    const result = await sweepMissedPings({ store, recorder, logger });
    expect(result.recorded).toBe(1);
    // Pod A wakes up late and records the same window again: deduplicated.
    const [late] = recorder.missed;
    const again = await recorder.recordMissedRun({
      slice: late!.slice,
      deadline: late!.deadline,
      message: "late",
      idempotencyKey: [...recorder.keys][0]!,
    });
    expect(again?.duplicate).toBe(true);
    expect(recorder.missed).toHaveLength(1);
    // The window is advanced: nothing further to claim.
    expect(await store.claimDue({ limit: 10 })).toHaveLength(0);
  });

  it("a new endpoint with no deadline is never claimed", async () => {
    const store = createEndpointStore({ db: testDb.db });
    await store.create({ slice: slice(5000), tokenHash: mintPushToken().tokenHash, deadline: null });
    const claimed = (await store.claimDue({ limit: 500 })).filter((c) => c.slice.configurationId === "cfg-5000");
    expect(claimed).toHaveLength(0);
  });

  it("a start call keeps the earlier deadline of a run that never finished", async () => {
    const store = createEndpointStore({ db: testDb.db });
    const s = slice(2000);
    await store.create({ slice: s, tokenHash: mintPushToken().tokenHash, deadline: null });
    const at = (minutes: number) => new Date(Date.UTC(2040, 0, 1, 10, minutes));
    const start = async (minutes: number) => {
      const row = await store.find({ slice: s });
      await store.applyStart({ id: row!.id, at: at(minutes), finishBy: at(minutes + 30) });
      return store.find({ slice: s });
    };
    expect((await start(0))?.nextDeadline).toEqual(at(30));
    const second = await start(5);
    expect(second?.nextDeadline).toEqual(at(30));
    expect(second?.lastStartAt).toEqual(at(5));

    // Moved only while nobody else moved it.
    await store.moveDeadline({ id: second!.id, from: at(0), to: at(1) });
    expect((await store.find({ slice: s }))?.nextDeadline).toEqual(at(30));
    await store.moveDeadline({ id: second!.id, from: at(30), to: null });
    expect((await store.find({ slice: s }))?.nextDeadline).toBeNull();
  });
});
