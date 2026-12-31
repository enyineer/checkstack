/**
 * `queued` mode against a REAL Postgres with two instances: arrival order,
 * nothing lost, nothing started twice, also when the instance that ended a run
 * dies before starting the next one. The real engine, run store, automation
 * store and advisory lock; only the queue is in memory.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { createAdvisoryLockService } from "@checkstack/backend-api/host";
import { SYSTEM_ACTOR, type Logger } from "@checkstack/common";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import { createActionRegistry } from "../action-registry";
import { createAutomationStore } from "../automation-store";
import * as schema from "../schema";
import { claimQueuedRun, recoverStalledRun } from "./engine";
import {
  createQueueDrainRequester,
  drainRunQueue,
  QUEUE_DRAIN_QUEUE_NAME,
  QUEUE_LIMIT,
  withQueuedRunCleanup,
} from "./run-queue";
import { createRunStore } from "./run-state";
import { createRunStateStore } from "./run-state-store";
import { startStalledSweeper } from "./stalled-sweeper";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import { handleTriggerFiring } from "./trigger-subscriber";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../..", "drizzle");
const AUTOMATION = "queued-automation";
const quiet: Logger = { debug() {}, info() {}, warn() {}, error() {} };

/** What the release before this one stored: no scope, the default max_runs. */
const storedDefinition = (overrides: Record<string, unknown> = {}) => ({
  name: "Queued",
  triggers: [{ event: "test.event" }],
  conditions: [],
  actions: [
    { wait_for_trigger: { event: "release.event" } },
    { action: "test.record", config: { value: "{{ trigger.payload.id }}" } },
  ],
  mode: "queued",
  max_runs: 10,
  ...overrides,
});

let testDb: TestDb<typeof schema>;

describe.skipIf(!isIntegrationEnabled())("queued mode", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.db.delete(schema.automations);
  });

  /** Executed ids, in order, over all instances. */
  const recording = () => {
    const record = makeRecordingAction();
    const actions = createActionRegistry();
    actions.register(record.definition, testPlugin);
    return { actions, executed: () => record.calls.map((call) => call.value) };
  };

  const setup = async (overrides: Record<string, unknown> = {}) => {
    await testDb.pool.query(
      `INSERT INTO automations (id, name, definition, run_as_application_id) VALUES ($1, 'Queued', $2, 'app-test')`,
      [AUTOMATION, JSON.stringify(storedDefinition(overrides))],
    );
    const { actions, executed } = recording();

    const pod = () => {
      const { db, pool } = testDb.openPool({ max: 4 });
      const { deps, queue } = makeDispatchDeps({ actions });
      const requests: Array<Promise<void>> = [];
      const request = createQueueDrainRequester({
        queueManager: queue.manager,
        runStore: () => deps.runStore,
        logger: quiet,
      });
      deps.requestQueueDrain = request;
      deps.runStore = createRunStore(db, quiet, undefined, ({ automationId, status }) => {
        if (status !== "pending" && status !== "running" && status !== "waiting") {
          requests.push(request({ automationId }));
        }
      });
      deps.runStateStore = createRunStateStore(db);
      const locks = createAdvisoryLockService(testDb.openPool({ max: 4 }).pool);
      deps.withConcurrencyLock = (key, fn) => locks.withXactLock({ key, fn });
      const automationStore = createAutomationStore(db, quiet);
      const fire = (id: string, contextKey: string | null = null) =>
        handleTriggerFiring({
          deps,
          automationStore,
          qualifiedEventId: "test.event",
          triggerPayload: { id },
          actor: SYSTEM_ACTOR,
          contextKey,
        });
      /** End the runs that wait for their release. */
      const release = (contextKey: string | null = null) =>
        handleTriggerFiring({
          deps,
          automationStore,
          qualifiedEventId: "release.event",
          triggerPayload: {},
          actor: SYSTEM_ACTOR,
          contextKey,
        });
      return { deps, db, pool, queue, requests, automationStore, fire, release };
    };
    const pods = [pod(), pod()] as const;

    /** Run the queued drain jobs of all instances, on both at once. */
    const drain = async () => {
      for (let round = 0; round < 5; round++) {
        await Promise.all(pods.flatMap((p) => p.requests.splice(0)));
        const jobs = pods.flatMap((p) =>
          p.queue.jobs.splice(0).filter((job) => job.queue === QUEUE_DRAIN_QUEUE_NAME),
        );
        if (jobs.length === 0) return;
        await Promise.all(
          pods.map((p) =>
            drainRunQueue({
              deps: p.deps,
              automationStore: p.automationStore,
              automationId: AUTOMATION,
            }),
          ),
        );
      }
    };
    /** Lose the jobs, as an instance that dies does. */
    const crash = async () => {
      await Promise.all(pods.flatMap((p) => p.requests.splice(0)));
      for (const p of pods) p.queue.jobs.splice(0);
    };
    return { pods, drain, crash, executed };
  };

  const counter = async () => {
    const [row] = await testDb.db
      .select({
        count: schema.automations.skippedCount,
        lastAt: schema.automations.lastSkippedAt,
        updatedAt: schema.automations.updatedAt,
      })
      .from(schema.automations);
    if (!row) throw new Error("the automation is stored");
    return row;
  };
  const rows = () =>
    testDb.db
      .select()
      .from(schema.automationRuns)
      .orderBy(schema.automationRuns.queuedAt, schema.automationRuns.startedAt);
  const inStatus = async (status: string) =>
    (await rows()).filter((row) => row.status === status);
  const ids = (list: Array<{ triggerPayload: Record<string, unknown> }>) =>
    list.map((row) => String(row.triggerPayload.id));

  it("runs one at a time, in the order of arrival, for a definition of the release before", async () => {
    const { pods, drain, executed } = await setup();
    const [a, b] = pods;
    for (const id of ["1", "2", "3"]) await a.fire(id);
    await b.fire("4");
    expect(await inStatus("waiting")).toHaveLength(1);
    expect(ids(await inStatus("pending"))).toEqual(["2", "3", "4"]);

    for (let i = 0; i < 4; i++) {
      await (i % 2 ? a : b).release();
      await drain();
      expect((await inStatus("waiting")).length + (await inStatus("running")).length).toBeLessThanOrEqual(1);
    }
    expect(executed()).toEqual(["1", "2", "3", "4"]);
    expect(await inStatus("success")).toHaveLength(4);
  });

  it("stores one time for the arrival of a run that waits, or it would count as started", async () => {
    const { pods } = await setup();
    for (const id of ["1", "2", "3"]) await pods[0].fire(id);
    // Compared in the database: a Date drops the microseconds that differed.
    const waiting = await testDb.db
      .select({
        sameTime: sql<boolean>`${schema.automationRuns.startedAt} = ${schema.automationRuns.queuedAt}`,
      })
      .from(schema.automationRuns)
      .where(eq(schema.automationRuns.status, "pending"));
    expect(waiting).toEqual([{ sameTime: true }, { sameTime: true }]);
  });

  it("loses and duplicates nothing when events and drains race on two instances", async () => {
    const { pods, drain, executed } = await setup();
    const sent = Array.from({ length: 16 }, (_, i) => String(i));
    await Promise.all(sent.map((id, i) => pods[i % 2 ? 1 : 0].fire(id)));
    expect(await inStatus("waiting")).toHaveLength(1);
    expect(await inStatus("pending")).toHaveLength(15);
    const arrival = [
      ...ids(await inStatus("waiting")),
      ...ids(await inStatus("pending")),
    ];

    for (let i = 0; i < sent.length; i++) {
      await pods[i % 2 ? 1 : 0].release();
      // Both instances try to start the next one.
      await Promise.all(
        pods.map((p) =>
          drainRunQueue({ deps: p.deps, automationStore: p.automationStore, automationId: AUTOMATION }),
        ),
      );
      await drain();
      expect((await inStatus("waiting")).length + (await inStatus("running")).length).toBeLessThanOrEqual(1);
    }
    expect(executed()).toEqual(arrival);
    expect(new Set(executed()).size).toBe(sent.length);
  });

  it("starts the next run although the instance died after the run ended", async () => {
    const { pods, drain, crash, executed } = await setup();
    const [a, b] = pods;
    await a.fire("1");
    await a.fire("2");
    await a.release();
    await crash();
    expect(ids(await inStatus("pending"))).toEqual(["2"]);

    const sweeper = startStalledSweeper({
      deps: b.deps,
      automationStore: b.automationStore,
      logger: quiet,
      intervalMs: 3_600_000,
    });
    await sweeper.sweep();
    await sweeper.stopAndWait();
    await drain();
    await b.release();
    expect(executed()).toEqual(["1", "2"]);
  });

  it("does not let a new event pass the ones that wait while the next start is due", async () => {
    const { pods, drain, crash, executed } = await setup();
    const [a, b] = pods;
    await a.fire("1");
    await a.fire("2");
    await a.release();
    await crash();
    await b.fire("3");
    await drain();
    await a.release();
    await drain();
    await a.release();
    expect(executed()).toEqual(["1", "2", "3"]);
  });

  it("continues a run whose instance died between starting it and its first step", async () => {
    const { pods, crash, executed } = await setup();
    const [a, b] = pods;
    await a.fire("1");
    await a.fire("2");
    await a.release();
    await crash();
    const [waiting] = await inStatus("pending");
    const run = await a.deps.runStore.nextQueuedRun({ automationId: AUTOMATION });
    const automation = await a.automationStore.getById(AUTOMATION);
    if (!waiting || !run || !automation) throw new Error("setup");
    const loaded = { ...automation, runAs: automation.runAs ?? null };
    // Claimed, never executed.
    expect(await claimQueuedRun(a.deps, { automation: loaded, run })).toBeDefined();
    expect(ids(await inStatus("running"))).toEqual(["2"]);

    await recoverStalledRun(b.deps, { runId: waiting.id, automation: loaded, staleAfterMs: -1 });
    await b.release();
    expect(executed()).toEqual(["1", "2"]);
  });

  it("skips a canceled waiting run and goes on with the next", async () => {
    const { pods, drain, executed } = await setup();
    const [a] = pods;
    for (const id of ["1", "2", "3"]) await a.fire(id);
    const [second] = await inStatus("pending");
    if (!second) throw new Error("setup");
    await a.deps.runStore.updateRunStatus(second.id, "cancelled");
    await drain();
    await a.release();
    await drain();
    await a.release();
    expect(executed()).toEqual(["1", "3"]);
  });

  it("queues each context key on its own", async () => {
    const { pods, drain, executed } = await setup({ concurrency_scope: "context_key" });
    const [a, b] = pods;
    await a.fire("a1", "a");
    await a.fire("a2", "a");
    await b.fire("b1", "b");
    await b.fire("b2", "b");
    expect(ids(await inStatus("waiting")).toSorted()).toEqual(["a1", "b1"]);
    expect(ids(await inStatus("pending"))).toEqual(["a2", "b2"]);
    await a.release("b");
    await drain();
    expect(ids(await inStatus("waiting")).toSorted()).toEqual(["a1", "b2"]);
    await a.release("a");
    await drain();
    await b.release("a");
    await b.release("b");
    expect(executed()).toEqual(["b1", "a1", "a2", "b2"]);
  });

  it(`counts what arrives behind ${QUEUE_LIMIT} waiting runs and records one run per filled queue`, async () => {
    const { pods, drain } = await setup();
    const [a] = pods;
    for (let i = 0; i <= QUEUE_LIMIT + 3; i++) await a.fire(String(i));
    expect(await inStatus("pending")).toHaveLength(QUEUE_LIMIT);
    const skipped = await inStatus("skipped");
    expect(ids(skipped)).toEqual([String(QUEUE_LIMIT + 1)]);
    expect(skipped[0]?.errorMessage).toContain(`${QUEUE_LIMIT} runs were already waiting`);
    expect(skipped[0]?.finishedAt).not.toBeNull();
    expect((await counter()).count).toBe(3);

    // One place frees and fills again: the same queue, so no second row.
    await a.release();
    await drain();
    await a.fire("refill");
    await a.fire("lost-again");
    expect(await inStatus("skipped")).toHaveLength(1);
    expect((await counter()).count).toBe(4);
  }, 60_000);

  it("counts an event dropped in single mode without touching the edit time", async () => {
    const { pods } = await setup({ mode: "single" });
    const [a, b] = pods;
    await a.fire("1");
    const before = await counter();
    expect(before).toMatchObject({ count: 0, lastAt: null });
    await a.fire("2");
    await b.fire("3");
    const after = await counter();
    expect(after.count).toBe(2);
    expect(after.lastAt).not.toBeNull();
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(await rows()).toHaveLength(1);
    expect((await a.automationStore.getById(AUTOMATION))?.skippedEvents).toEqual({
      count: 2,
      lastAt: expect.any(Date),
    });
  });

  it("counts every event the parallel limit drops, also when two instances drop at once", async () => {
    const { pods } = await setup({ mode: "parallel", max_runs: 2 });
    await Promise.all(Array.from({ length: 20 }, (_, i) => pods[i % 2 ? 1 : 0].fire(String(i))));
    expect(await rows()).toHaveLength(2);
    expect((await counter()).count).toBe(18);
  });

  it("starts the count over when the mode or the limit changes, and only then", async () => {
    const { pods } = await setup({ mode: "single" });
    const [a] = pods;
    await a.fire("1");
    await a.fire("2");
    const stored = await a.automationStore.getById(AUTOMATION);
    if (!stored) throw new Error("the automation is stored");
    expect(stored.skippedEvents?.count).toBe(1);

    const renamed = await a.automationStore.update({
      id: AUTOMATION,
      name: "Renamed",
      definition: { ...stored.definition, name: "Renamed" },
    });
    expect(renamed.skippedEvents?.count).toBe(1);

    for (const change of [
      { mode: "parallel" },
      { max_runs: 3 },
      { concurrency_scope: "context_key" },
    ] as const) {
      await testDb.db.update(schema.automations).set({ skippedCount: 5, lastSkippedAt: new Date() });
      const current = await a.automationStore.getById(AUTOMATION);
      if (!current) throw new Error("the automation is stored");
      const changed = await a.automationStore.update({
        id: AUTOMATION,
        definition: { ...current.definition, ...change },
      });
      expect(changed.skippedEvents).toBeUndefined();
    }
  });

  it("cancels what waits when the automation is turned off, by any instance", async () => {
    const { pods, drain, executed } = await setup();
    const [a, b] = pods;
    for (const id of ["1", "2", "3"]) await a.fire(id);
    const store = withQueuedRunCleanup({ store: b.automationStore, runStore: b.deps.runStore });
    await store.toggle(AUTOMATION, false);
    expect(ids(await inStatus("cancelled"))).toEqual(["2", "3"]);
    await a.release();
    await drain();
    expect(executed()).toEqual(["1"]);
  });

  it("cancels what waits when an instance of the release before turned it off", async () => {
    const { pods } = await setup();
    const [a] = pods;
    for (const id of ["1", "2"]) await a.fire(id);
    await testDb.db
      .update(schema.automations)
      .set({ status: "disabled" })
      .where(eq(schema.automations.id, AUTOMATION));
    await drainRunQueue({ deps: a.deps, automationStore: a.automationStore, automationId: AUTOMATION });
    expect(ids(await inStatus("cancelled"))).toEqual(["2"]);
  });

  it("removes what waits with the automation", async () => {
    const { pods, drain } = await setup();
    const [a] = pods;
    for (const id of ["1", "2"]) await a.fire(id);
    await a.automationStore.delete(AUTOMATION);
    await drainRunQueue({ deps: a.deps, automationStore: a.automationStore, automationId: AUTOMATION });
    await drain();
    expect(await rows()).toEqual([]);
  });
});
