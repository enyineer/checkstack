/**
 * The problems engine against a REAL Postgres: the report transaction (lock,
 * dedupe, row + timeline + outbox in one commit), the outbox dispatcher
 * (SKIP LOCKED, lease, same idempotency key after a crash), the per-kind SQL
 * read filter (the leak matrix, applied before pagination), deletion hooks,
 * retention, and that the hot queries use their indexes.
 *
 * Gated on CHECKSTACK_IT (shared compose Postgres), like the other
 * `*.it.test.ts` files.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { AuthUser } from "@checkstack/backend-api";
import { z } from "zod";
import { EMPTY_READ_SCOPE, isRuleGranted, migrationChain, Versioned } from "@checkstack/common";
import {
  fixtureAnomalyKind,
  fixtureAnomalyRule,
  fixtureHealthKind,
  fixtureSatelliteKind,
  fixtureSatelliteRule,
  fixtureScopeOf,
  fixtureSystemType,
  LEAK_MATRIX_SYSTEM,
  leakMatrixCallers,
  type FixtureCaller, fixtureStory, fixtureCondition } from "@checkstack/problems-common/testing";
import {
  defineProblemKind,
  type ProblemEvidence,
  type ProblemKey,
  type ProblemKind,
  type ProblemMessage,
  type ProblemTriggerEvent,
  type ProblemTriggerPayload,
} from "@checkstack/problems-common";
import * as schema from "./schema";
import { createProblemsRegistry } from "./registry";
import { createProblemsService } from "./service";
import { createProblemStore, type ProblemsDb } from "./store";
import {
  createOutboxStore,
  dispatchOutbox,
  emitRemoved,
  MAX_OUTBOX_ATTEMPTS,
  outboxIdempotencyKey,
} from "./outbox";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const MIN = 60_000;

let testDb: TestDb<typeof schema>;
let db: ProblemsDb;
let pool: TestDb<typeof schema>["pool"];

interface Sent {
  kindId: string;
  message: ProblemMessage;
  idempotencyKey: string;
  problemId: string;
  defaultFollowerUserIds: string[];
}

function callerToUser({ caller }: { caller: FixtureCaller }): AuthUser {
  if (caller.isService) return { type: "service", pluginId: "test" };
  return { type: "user", id: caller.name, accessRules: caller.rules.map((r) => r.qualifiedId) };
}

const callersByUserId = new Map(leakMatrixCallers.map(({ caller }) => [caller.name, caller]));
const fakeAuth = {
  resolveReadScope: async ({ userId, objectType }: { userId?: string; objectType: string }) => {
    const caller = userId ? callersByUserId.get(userId) : undefined;
    if (!caller || objectType !== fixtureSystemType) return EMPTY_READ_SCOPE;
    return fixtureScopeOf({ caller });
  },
};

function setup({ now }: { now: { value: Date } }) {
  const registry = createProblemsRegistry();
  const service = createProblemsService({ registry });
  const sent: Sent[] = [];
  const triggers: Array<{ event: ProblemTriggerEvent; payload: ProblemTriggerPayload }> = [];
  const timers: Array<{ problemId: string; closeAt: Date }> = [];
  /** Set to make every notification of a kind fail. */
  const faults: { notify?: Error } = {};
  const register = <TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
    kind: ProblemKind<TKey, TEvidence>,
  ) => {
    registry.addKind({
      kind,
      pluginId: kind.ownerPluginId,
      registration: {
        notify: async ({ message, idempotencyKey, problem, defaultFollowerUserIds }) => {
          if (faults.notify) throw faults.notify;
          sent.push({ kindId: kind.id, message, idempotencyKey, problemId: problem.id, defaultFollowerUserIds });
        },
      },
    });
    return service.kindHandle(kind, {});
  };
  const health = register(fixtureHealthKind);
  const satellite = register(fixtureSatelliteKind);
  registry.addKind({ kind: fixtureAnomalyKind, pluginId: fixtureAnomalyKind.ownerPluginId, registration: {} });
  const anomaly = service.kindHandle(fixtureAnomalyKind, {});
  // A maintenance-like mute source: systems in `mutedSystems` are muted by "mw-1".
  const mutedSystems = new Set<string>();
  const muteSource = {
    id: "window",
    noun: "maintenance window",
    mutedFor: async ({ systemId }: { systemId: string | null }) =>
      systemId && mutedSystems.has(systemId) ? { id: "mw-1" } : null,
  };
  const mute = service.muteHandle({
    muteKind: registry.addMuteSource({ source: muteSource, pluginId: "fakemaint" }),
  });
  const emitTrigger = async ({
    event,
    payload,
  }: {
    event: ProblemTriggerEvent;
    payload: ProblemTriggerPayload;
  }) => {
    triggers.push({ event, payload });
  };
  const store = createProblemStore({ db });
  const outbox = createOutboxStore({ db });
  service.attachRuntime({
    store,
    announceRemoved: async ({ tx, rows }) => {
      await emitRemoved({ tx, rows, registry, emitTrigger, now: now.value });
    },
    auth: fakeAuth,
    now: () => now.value,
    logger: { warn: () => {}, debug: () => {} },
    userNames: async ({ ids }) => new Map(ids.map((id) => [id, id] as const)),
    scheduleTimer: async (args) => {
      timers.push(args);
    },
    scheduleDispatch: async () => {},
  });
  const drain = () =>
    dispatchOutbox({
      db,
      outbox,
      registry,
      now: () => now.value,
      defaultFollowers: async () => ["admin-1"],
      emitTrigger,
      logger: { warn: () => {} },
    });
  /** Advance the clock and fire every due timer (what the timer jobs do). */
  const advance = async (ms: number) => {
    now.value = new Date(now.value.getTime() + ms);
    for (const id of await store.dueProblemIds({ now: now.value, limit: 100 })) {
      await store.fireTimer({ problemId: id, now: now.value });
    }
    await drain();
  };
  return { service, store, outbox, sent, faults, triggers, emitTrigger, timers, health, satellite, anomaly, drain, advance, registry, mutedSystems, mute };
}

const systemKey = { systemId: "sys-1", environmentId: null };

describe.skipIf(!isIntegrationEnabled())("problems engine (Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    db = testDb.db;
    pool = testDb.pool;
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE problems, problem_source_events CASCADE");
  });

  it("opens, recovers and closes with the timeline and outbox written in the same commit", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const opened = await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: ["http"] },
      observedAt: now.value,
    });
    expect(opened.state).toBe("open");
    expect(opened.href).toBe(`/problems/${opened.problemId}`);
    const outboxRows = await pool.query("SELECT seq, event_type, message FROM problem_outbox");
    expect(outboxRows.rows).toEqual([{ seq: 1, event_type: "opened", message: "opened" }]);

    await env.drain();
    expect(env.sent.map((s) => s.message)).toEqual(["opened"]);

    now.value = new Date(now.value.getTime() + MIN);
    const clear = await env.health.report({
      key: systemKey,
      condition: "clear",
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: [] },
      observedAt: now.value,
    });
    expect(clear.state).toBe("recovering");
    expect(env.timers.at(-1)?.problemId).toBe(opened.problemId ?? "");

    await env.advance(2 * MIN);
    expect(env.sent.map((s) => s.message)).toEqual(["opened", "recovered"]);
    const detail = await env.service.getProblem({
      user: { type: "service", pluginId: "t" },
      auth: fakeAuth,
      id: opened.problemId ?? "",
    });
    expect(detail.state).toBe("closed");
    expect(detail.events.map((e) => e.type)).toEqual(["opened", "recovering", "closed"]);
    expect(detail.evidenceAtOpen).toEqual({ failingChecks: ["http"] });
    expect(detail.evidenceAtClose).toEqual({ failingChecks: [] });
  });

  it("a report at a newer evidence version migrates the stored evidence forward and keeps the dedupe key", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: ["http"] },
      observedAt: now.value,
    });
    const [before] = await db.select().from(schema.problems);
    expect(before!.evidenceVersion).toBe(1);

    // The same kind, one release later: evidence v2 with a migration. The key
    // (and so the dedupe key) is unchanged, so the open problem continues.
    const evolved = defineProblemKind({
      plugin: { pluginId: fixtureHealthKind.ownerPluginId },
      id: fixtureHealthKind.localId,
      label: fixtureHealthKind.label,
      description: fixtureHealthKind.description,
      icon: fixtureHealthKind.icon,
      key: fixtureHealthKind.key,
      evidence: new Versioned({
        version: 2,
        schema: z.object({ failingChecks: z.array(z.string()), total: z.number() }),
        migrations: migrationChain<{ failingChecks: string[] }>().step({
          fromVersion: 1,
          toVersion: 2,
          description: "add total",
          migrate: ({ failingChecks }) => ({ failingChecks, total: failingChecks.length }),
        }),
      }),
      gate: fixtureHealthKind.gate,
      gateId: (key) => key.systemId,
      systemId: (key) => key.systemId,
      recovery: { defaultMs: 2 * MIN },
    });
    const handle = env.service.kindHandle(evolved, {});
    now.value = new Date(now.value.getTime() + MIN);
    await handle.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: ["http", "tcp"], total: 2 },
      observedAt: now.value,
    });
    const rows = await db.select().from(schema.problems);
    expect(rows).toHaveLength(1);
    const [after] = rows;
    expect(after!.dedupeKey).toBe(before!.dedupeKey);
    expect(after!.evidenceVersion).toBe(2);
    expect(after!.evidenceAtOpen).toEqual({ failingChecks: ["http"], total: 1 });
    expect(after!.evidenceLatest).toEqual({ failingChecks: ["http", "tcp"], total: 2 });
  });

  it("findActiveMany answers from ONE query: a Map of dedupe key to the open problem, empty once closed", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const other = { systemId: "sys-2", environmentId: null };
    const opened = await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: ["http"] },
      observedAt: now.value,
    });
    const found = await env.health.findActiveMany([other, systemKey, systemKey]);
    const lookup = (key: typeof systemKey) => found.get(env.health.dedupeKeyOf({ key }))?.id ?? null;
    expect([lookup(other), lookup(systemKey)]).toEqual([null, opened.problemId]);
    expect(found.size).toBe(1);
    await env.health.report({
      key: systemKey,
      condition: "clear",
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: [] },
      observedAt: now.value,
    });
    await env.advance(10 * MIN);
    expect(await env.health.findActiveMany([systemKey])).toEqual(new Map());
  });

  it("GUARD: a flapping source sends opened, recovered, flapping while flapping and one final recovered", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const report = (condition: "bad" | "clear") =>
      env.health.report({
        key: systemKey,
        ...fixtureCondition(condition),
        severity: "error",
        title: "Flappy",
        evidence: { failingChecks: condition === "bad" ? ["http"] : [] },
        observedAt: now.value,
      });
    // 12 cycles over 4 h: 10 min bad, then healthy long enough to close (R = 2 min).
    for (let cycle = 0; cycle < 12; cycle++) {
      await report("bad");
      await env.drain();
      await env.advance(10 * MIN);
      await report("clear");
      await env.advance(10 * MIN);
    }
    const whileFlapping = env.sent.map((s) => s.message);
    expect(whileFlapping).toEqual(["opened", "recovered", "flapping"]);
    // Stable for S: exactly one final "recovered".
    await env.advance(60 * MIN);
    expect(env.sent.map((s) => s.message)).toEqual(["opened", "recovered", "flapping", "recovered"]);
    const rows = await pool.query("SELECT count(*)::int AS n FROM problems");
    expect(rows.rows[0].n).toBe(1); // a reopen within W continues the same problem
  });

  it("GUARD: emits the automation triggers opened, escalated, recovered, closed and flapping once each", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const report = (condition: "bad" | "clear", severity: "error" | "critical" = "error") =>
      env.health.report({
        key: systemKey,
        ...fixtureCondition(condition),
        severity,
        title: "Checkout failing",
        evidence: { failingChecks: condition === "bad" ? ["http"] : [] },
        observedAt: now.value,
      });
    const opened = await report("bad");
    await env.drain();
    now.value = new Date(now.value.getTime() + MIN);
    await report("bad", "critical");
    await env.drain();
    now.value = new Date(now.value.getTime() + MIN);
    await report("clear", "critical");
    await env.drain();
    await env.advance(3 * MIN); // closes after R = 2 min
    expect(env.triggers.map((t) => t.event)).toEqual(["opened", "escalated", "recovered", "resolved"]);
    const [first, escalated, , closed] = env.triggers;
    expect(first!.payload).toMatchObject({
      event: "opened",
      problemId: opened.problemId!,
      kindId: fixtureHealthKind.id,
      kindLabel: fixtureHealthKind.label,
      title: "Checkout failing",
      severity: "error",
      systemId: "sys-1",
      href: `/problems/${opened.problemId}`,
      closedAt: null,
      occurrence: 1,
    });
    expect(escalated!.payload.note).toBe("From error to critical");
    expect(closed!.payload.closedAt).not.toBeNull();
    // A redrain sends nothing twice.
    await env.drain();
    expect(env.triggers).toHaveLength(4);

    // It comes back within W: one flapping trigger, and passes while flapping
    // do not fire `recovered`; the final close fires `closed` once.
    await report("bad", "critical");
    await env.drain();
    await env.advance(5 * MIN);
    await report("clear", "critical");
    await env.drain();
    await env.advance(5 * MIN);
    await report("bad", "critical");
    await env.drain();
    await env.advance(5 * MIN);
    await report("clear", "critical");
    await env.advance(60 * MIN);
    expect(env.triggers.map((t) => t.event)).toEqual([
      "opened",
      "escalated",
      "recovered",
      "resolved",
      "flapping",
      "resolved",
    ]);
  });

  it("applies a redelivered sourceEventId once", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const input = {
      key: systemKey,
      condition: "bad" as const,
      story: fixtureStory(),
      severity: "error" as const,
      title: "Down",
      evidence: { failingChecks: ["http"] },
      observedAt: now.value,
      sourceEventId: "run-1",
    };
    const first = await env.health.report(input);
    const again = await env.health.report({ ...input, severity: "critical" });
    expect(again.problemId).toBe(first.problemId);
    const events = await pool.query("SELECT type FROM problem_events ORDER BY seq");
    expect(events.rows.map((r: { type: string }) => r.type)).toEqual(["opened"]);
  });

  it("serializes concurrent writers of one key into ONE problem (advisory lock)", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const second = testDb.openPool({ max: 5 });
    const otherStore = createProblemStore({ db: second.db });
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        (i % 2 === 0 ? env.store : otherStore).applyReport({
          identity: {
            kindId: fixtureHealthKind.id,
            dedupeKey: fixtureHealthKind.dedupeKey(systemKey),
            key: systemKey,
            keyVersion: 1,
            gateId: "sys-1",
            systemId: "sys-1",
            environmentId: null,
          },
          report: {
            condition: "bad",
            severity: "error",
            title: "Down",
            summary: null,
            evidence: { failingChecks: ["http"] },
            observedAt: new Date(now.value.getTime() + i),
            recoveryMs: 2 * MIN,
            flapLookbackMs: undefined,
          },
          kind: { clear: "edge", notifyOnDeescalate: false },
          mutedNow: null,
        }),
      ),
    );
    expect(new Set(results.map((r) => r.problemId)).size).toBe(1);
    const rows = await pool.query("SELECT count(*)::int AS n FROM problems");
    expect(rows.rows[0].n).toBe(1);
    const outbox = await pool.query("SELECT count(*)::int AS n FROM problem_outbox");
    expect(outbox.rows[0].n).toBe(1);
  });

  it("GUARD: a crash between send and stamp retries with the SAME idempotency key", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const { problemId } = await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Down",
      evidence: { failingChecks: ["http"] },
      observedAt: now.value,
    });
    await env.outbox.announceNext({ now: now.value, announce: async () => undefined });
    // "Crash": the row is claimed (and the message sent) but never stamped.
    const claimed = await env.outbox.claim({ now: now.value, leaseMs: 60_000, limit: 10 });
    expect(claimed).toHaveLength(1);
    // Inside the lease, nobody else takes it.
    expect(await env.outbox.claim({ now: now.value, leaseMs: 60_000, limit: 10 })).toHaveLength(0);
    // After the lease the dispatcher retries the same row with the same key.
    now.value = new Date(now.value.getTime() + 61_000);
    await env.drain();
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]?.idempotencyKey).toBe(outboxIdempotencyKey({ problemId: problemId ?? "", seq: 1 }));
    expect(await env.outbox.pendingCount()).toBe(0);
  });

  it("concurrent dispatchers never claim the same row (SKIP LOCKED)", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    for (let i = 0; i < 20; i++) {
      await env.health.report({
        key: { systemId: `sys-${i}`, environmentId: null },
        condition: "bad",
        story: fixtureStory(),
        severity: "error",
        title: "Down",
        evidence: { failingChecks: ["http"] },
        observedAt: now.value,
      });
    }
    while (await env.outbox.announceNext({ now: now.value, announce: async () => undefined }));
    const second = createOutboxStore({ db: testDb.openPool({ max: 2 }).db });
    const [a, b] = await Promise.all([
      env.outbox.claim({ now: now.value, leaseMs: 60_000, limit: 15 }),
      second.claim({ now: now.value, leaseMs: 60_000, limit: 15 }),
    ]);
    const ids = [...a, ...b].map((row) => row.id);
    expect(ids).toHaveLength(20);
    expect(new Set(ids).size).toBe(20);
  });

  const reportBad = (env: ReturnType<typeof setup>, at: Date, systemId = "sys-1") =>
    env.health.report({
      key: { systemId, environmentId: null },
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Down",
      evidence: { failingChecks: ["http"] },
      observedAt: at,
    });

  it("GUARD: a notification that keeps failing neither delays nor loses the triggers", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    env.faults.notify = new Error("mail server down");
    await reportBad(env, now.value, "sys-1");
    await reportBad(env, now.value, "sys-2");
    await env.drain();
    expect(env.triggers.map((t) => [t.event, t.payload.systemId])).toEqual([
      ["opened", "sys-1"],
      ["opened", "sys-2"],
    ]);
    // The end is announced too, although the opening is still being retried.
    now.value = new Date(now.value.getTime() + 1000);
    await env.health.report({
      key: systemKey,
      condition: "clear",
      title: "Down",
      evidence: { failingChecks: [] },
      observedAt: now.value,
    });
    await env.advance(2 * MIN);
    expect(env.triggers.filter((t) => t.payload.systemId === "sys-1").map((t) => t.event)).toEqual([
      "opened",
      "recovered",
      "resolved",
    ]);
    for (let i = 0; i < 4 * MAX_OUTBOX_ATTEMPTS; i++) await env.advance(16 * MIN);
    expect(await env.outbox.pendingCount()).toBe(0);
    expect(env.triggers).toHaveLength(4);
    expect(env.sent).toEqual([]);
  });

  it("GUARD: concurrent dispatchers announce every trigger exactly once, with a slow notification", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    for (let i = 0; i < 12; i++) await reportBad(env, now.value, `sys-${i}`);
    const other = testDb.openPool({ max: 4 }).db;
    const drainOn = (database: ProblemsDb) =>
      dispatchOutbox({
        db: database,
        outbox: createOutboxStore({ db: database }),
        registry: env.registry,
        now: () => now.value,
        // Every claim is already expired: another instance may take it again.
        leaseMs: -1,
        defaultFollowers: async () => [],
        emitTrigger: env.emitTrigger,
        logger: { warn: () => {} },
      });
    await Promise.all([drainOn(db), drainOn(other), drainOn(other)]);
    expect(env.triggers).toHaveLength(12);
    expect(new Set(env.triggers.map((t) => t.payload.problemId)).size).toBe(12);
  });

  it("GUARD: a trigger that cannot be recorded stays due and rolls back", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    await reportBad(env, now.value);
    await dispatchOutbox({
      db,
      outbox: env.outbox,
      registry: env.registry,
      now: () => now.value,
      defaultFollowers: async () => [],
      emitTrigger: async () => {
        throw new Error("database gone");
      },
      logger: { warn: () => {} },
    });
    expect(env.triggers).toEqual([]);
    await env.drain();
    expect(env.triggers.map((t) => t.event)).toEqual(["opened"]);
    expect(env.sent.map((s) => s.message)).toEqual(["opened"]);
  });

  it("GUARD: deleting an open problem announces it as resolved; a closed one is silent", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    await reportBad(env, now.value, "sys-1");
    await reportBad(env, now.value, "sys-2");
    await env.drain();
    env.triggers.length = 0;
    expect(await env.health.closeActive({ key: { ...systemKey, systemId: "sys-2" }, reason: "Paused" })).toBe(true);
    await env.drain();
    expect(env.triggers.map((t) => [t.event, t.payload.systemId])).toEqual([["resolved", "sys-2"]]);
    expect(env.sent.map((s) => s.message)).toEqual(["opened", "opened", "recovered"]);
    env.triggers.length = 0;
    expect(await env.health.deleteForSubject({ systemId: "sys-1" })).toBe(1);
    expect(await env.health.deleteForSubject({ systemId: "sys-2" })).toBe(1);
    expect(env.triggers.map((t) => [t.event, t.payload.systemId, t.payload.state])).toEqual([
      ["resolved", "sys-1", "closed"],
    ]);
  });

  it("GUARD: a report from a clock that runs ahead does not hide the reports after it", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    await reportBad(env, new Date(now.value.getTime() + 30 * MIN));
    const [row] = await db.select().from(schema.problems);
    expect(row).toMatchObject({ observedAt: now.value, openedAt: now.value });
    now.value = new Date(now.value.getTime() + MIN);
    const clear = await env.health.report({
      key: systemKey,
      condition: "clear",
      title: "Down",
      evidence: { failingChecks: [] },
      observedAt: now.value,
    });
    expect(clear.state).toBe("recovering");
  });

  it("listActiveProblems tells the times a problem started apart, and leaves out what is over", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const { problemId } = await reportBad(env, now.value);
    const first = await env.service.listActiveProblems({});
    expect(first).toEqual([
      {
        id: problemId ?? "",
        kindId: fixtureHealthKind.id,
        escalatedAt: null,
        takenAt: null,
        systemId: "sys-1",
        title: "Down",
        severity: "error",
        muted: false,
        episode: 1,
        noticedAt: now.value,
        lastBadAt: now.value,
        recovering: false,
      },
    ]);
    await env.health.report({
      key: systemKey,
      condition: "clear",
      title: "Down",
      evidence: { failingChecks: [] },
      observedAt: now.value,
    });
    expect((await env.service.listActiveProblems({}))[0]?.recovering).toBe(true);
    await env.advance(3 * MIN);
    expect(await env.service.listActiveProblems({ problemIds: [problemId ?? ""] })).toEqual([]);
    env.mutedSystems.add("sys-1");
    await reportBad(env, now.value);
    const [again] = await env.service.listActiveProblems({ problemIds: [problemId ?? ""] });
    expect(again).toMatchObject({ id: problemId ?? "", muted: true, noticedAt: now.value });
    expect(again?.episode).toBeGreaterThan(1);
    // The end of the silence is news, but not another start.
    env.mutedSystems.delete("sys-1");
    now.value = new Date(now.value.getTime() + MIN);
    await env.mute.ended({ muteId: "mw-1" });
    const [after] = await env.service.listActiveProblems({});
    expect(after).toMatchObject({ muted: false, episode: again?.episode ?? 0, noticedAt: now.value });
    expect(await env.service.listActiveProblems({ afterId: problemId ?? "" })).toEqual([]);
    await env.drain();
    expect(env.triggers.at(-1)?.event).toBe("unmuted");
  });

  it("listActiveProblems tells when a problem got worse and whether a person took it", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const { problemId } = await reportBad(env, now.value);
    now.value = new Date(now.value.getTime() + MIN);
    await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "critical",
      title: "Down",
      evidence: { failingChecks: [] },
      observedAt: now.value,
    });
    const responder = () => env.service.listActiveProblems({ problemIds: [problemId ?? ""] });
    expect((await responder())[0]).toMatchObject({ escalatedAt: now.value, takenAt: null });
    // A plugin naming a responder is not a person taking it.
    await env.store.setResponder({
      problemId: problemId ?? "",
      userId: "u1",
      onlyIfUnset: false,
      byPerson: false,
      note: () => "n",
      now: now.value,
    });
    expect((await responder())[0]?.takenAt).toBeNull();
    await env.store.setResponder({
      problemId: problemId ?? "",
      userId: "u2",
      onlyIfUnset: false,
      byPerson: true,
      note: () => "n",
      now: now.value,
    });
    expect((await responder())[0]?.takenAt).toEqual(now.value);
  });

  it("passes the gate-rule holders as default followers for admin-only kinds", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    await env.satellite.report({
      key: { satelliteId: "sat-1" },
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Satellite gone",
      evidence: { lastSeenAt: "2026-06-01T00:00:00Z" },
      observedAt: now.value,
    });
    await env.drain();
    expect(env.sent[0]?.defaultFollowerUserIds).toEqual(["admin-1"]);
  });

  it("GUARD (leak matrix): lists apply each kind's gate in SQL before pagination", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const key = { systemId: LEAK_MATRIX_SYSTEM, environmentId: null };
    await env.health.report({
      key,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "health",
      evidence: { failingChecks: ["x"] },
      observedAt: now.value,
    });
    await env.anomaly.report({
      key: { ...key, series: "latency" },
      condition: "bad",
      story: fixtureStory(),
      severity: "warning",
      title: "anomaly",
      evidence: { value: 3 },
      observedAt: now.value,
    });
    // Noise the matrix callers must never see: another system, an admin-only kind.
    await env.health.report({
      key: { systemId: "other-system", environmentId: null },
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "other",
      evidence: { failingChecks: ["x"] },
      observedAt: now.value,
    });
    await env.satellite.report({
      key: { satelliteId: "sat-1" },
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "sat",
      evidence: { lastSeenAt: "x" },
      observedAt: now.value,
    });
    for (const { caller, expected } of leakMatrixCallers) {
      const user = callerToUser({ caller });
      const page = await env.service.listProblems({
        user,
        auth: fakeAuth,
        input: { systemIds: [LEAK_MATRIX_SYSTEM], limit: 1, offset: 0 },
      });
      // total counts only readable rows, so pagination cannot leak.
      expect({ caller: caller.name, total: page.total }).toEqual({
        caller: caller.name,
        total: expected.length,
      });
      const all = await env.service.listProblems({
        user,
        auth: fakeAuth,
        input: { limit: 50, offset: 0 },
      });
      const kinds = new Set(all.problems.map((p) => p.kindId));
      for (const kindId of [fixtureHealthKind.id, fixtureAnomalyKind.id]) {
        expect({ caller: caller.name, kindId, seen: kinds.has(kindId) }).toEqual({
          caller: caller.name,
          kindId,
          seen: expected.includes(kindId),
        });
      }
      const granted = caller.rules.map((r) => r.qualifiedId);
      expect({ caller: caller.name, sat: kinds.has(fixtureSatelliteKind.id) }).toEqual({
        caller: caller.name,
        sat: caller.isService === true || isRuleGranted({ granted, rule: fixtureSatelliteRule.qualifiedId }),
      });
      // The other system is visible only with the global system rule (or as a service).
      const sawOther = all.problems.some((p) => p.systemId === "other-system");
      expect({ caller: caller.name, sawOther }).toEqual({
        caller: caller.name,
        sawOther: caller.isService === true || caller.rules.some((r) => r.qualifiedId.endsWith("system.read")),
      });
    }

    // The search reads titles, ignores case, and takes "%" as the character.
    const service = leakMatrixCallers.find(({ caller }) => caller.isService)!.caller;
    const titlesFor = async (search: string) =>
      (
        await env.service.listProblems({
          user: callerToUser({ caller: service }),
          auth: fakeAuth,
          input: { search, limit: 50, offset: 0 },
        })
      ).problems.map((p) => p.title);
    expect(await titlesFor("SAT")).toEqual(["sat"]);
    expect(await titlesFor("%")).toEqual([]);
    // A permalink the caller cannot read is NOT_FOUND, not FORBIDDEN.
    const anomalyRow = await pool.query(
      `SELECT id FROM problems WHERE kind_id = $1`,
      [fixtureAnomalyKind.id],
    );
    const [readerWithoutAnomaly] = leakMatrixCallers;
    await expect(
      env.service.getProblem({
        user: callerToUser({ caller: readerWithoutAnomaly?.caller ?? { name: "x", rules: [] } }),
        auth: fakeAuth,
        id: anomalyRow.rows[0].id,
      }),
    ).rejects.toThrow("Problem not found");
    void fixtureAnomalyRule;
  });

  it("deletes a subject's problems by key containment and a system's problems", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    await env.satellite.report({
      key: { satelliteId: "sat-1" },
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "sat",
      evidence: { lastSeenAt: "x" },
      observedAt: now.value,
    });
    await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "health",
      evidence: { failingChecks: ["x"] },
      observedAt: now.value,
    });
    expect(await env.satellite.deleteForSubject({ satelliteId: "sat-1" })).toBe(1);
    expect(await env.satellite.deleteForSubject({ satelliteId: "sat-2" })).toBe(0);
    expect(await env.store.deleteForSystem({ systemId: "sys-1", announce: async () => {} })).toBe(1);
    const rows = await pool.query("SELECT count(*)::int AS n FROM problems");
    expect(rows.rows[0].n).toBe(0);
    const orphans = await pool.query("SELECT count(*)::int AS n FROM problem_outbox");
    expect(orphans.rows[0].n).toBe(0);
  });

  it("closes the open problem of a key nothing watches anymore and keeps it as history", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    for (const satelliteId of ["sat-1", "sat-2"]) {
      await env.satellite.report({
        key: { satelliteId },
        condition: "bad",
        story: fixtureStory(),
        severity: "error",
        title: satelliteId,
        evidence: { lastSeenAt: "x" },
        observedAt: now.value,
      });
    }
    expect(await env.satellite.listActiveKeys()).toEqual(
      expect.arrayContaining([{ satelliteId: "sat-1" }, { satelliteId: "sat-2" }]),
    );
    now.value = new Date("2026-06-01T00:10:00Z");
    const close = () =>
      env.satellite.closeActive({ key: { satelliteId: "sat-1" }, reason: "No longer watched" });
    expect(await close()).toBe(true);
    // Repeating it (a second instance) changes nothing.
    expect(await close()).toBe(false);
    expect(await env.satellite.listActiveKeys()).toEqual([{ satelliteId: "sat-2" }]);
    const { rows } = await pool.query(
      `SELECT p.state, p.closed_at, e.note, o.message
       FROM problems p
       JOIN problem_events e ON e.problem_id = p.id AND e.type = 'closed'
       JOIN problem_outbox o ON o.problem_id = p.id AND o.seq = e.seq`,
    );
    expect(rows).toEqual([
      { state: "closed", closed_at: now.value, note: "No longer watched", message: "recovered" },
    ]);
  });

  it("GUARD: a failure after an unwatched close opens a new problem; one after a recovery reopens", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    const first = String((await reportBad(env, now.value)).problemId);
    await env.advance(MIN);
    const story = fixtureStory({ headline: "Checkout is no longer checked" });
    expect(await env.health.closeActive({ key: systemKey, reason: "Paused", story })).toBe(true);
    await env.advance(MIN);
    const second = String((await reportBad(env, now.value)).problemId);
    await env.drain();
    expect(second).not.toBe(first);
    expect(env.sent.map((s) => [s.message, s.problemId])).toEqual([
      ["opened", first],
      ["recovered", first],
      ["opened", second],
    ]);
    // On-call listens to these: the page of the first problem ends, a new one starts.
    expect(env.triggers.map((t) => [t.event, t.payload.problemId])).toEqual([
      ["opened", first],
      ["resolved", first],
      ["opened", second],
    ]);
    const closed = await env.store.getRow({ problemId: first });
    expect(JSON.stringify(closed?.storyAtClose)).toContain("Checkout is no longer checked");

    await env.health.report({
      key: systemKey,
      condition: "clear",
      title: "Down",
      evidence: { failingChecks: [] },
      observedAt: now.value,
    });
    await env.advance(10 * MIN);
    const third = await reportBad(env, now.value);
    expect(third).toMatchObject({ problemId: second, state: "flapping" });
  });

  it("retention removes closed problems older than the window only", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "old",
      evidence: { failingChecks: ["x"] },
      observedAt: now.value,
    });
    await env.health.report({
      key: { systemId: "sys-2", environmentId: null },
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "open",
      evidence: { failingChecks: ["x"] },
      observedAt: now.value,
    });
    await pool.query(
      `UPDATE problems SET state = 'closed', closed_at = $1 WHERE system_id = 'sys-1'`,
      [new Date("2025-01-01T00:00:00Z")],
    );
    const removed = await env.store.sweepRetention({ before: new Date("2025-12-01T00:00:00Z"), batch: 1 });
    expect(removed).toBe(1);
    const left = await pool.query("SELECT system_id FROM problems");
    expect(left.rows.map((r) => r.system_id)).toEqual(["sys-2"]);
  });

  it("GUARD: opened while muted stays silent; the mute ending sends ONE still-open", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    env.mutedSystems.add("sys-1");
    await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "During maintenance",
      evidence: { failingChecks: ["x"] },
      observedAt: now.value,
    });
    await env.drain();
    expect(env.sent).toHaveLength(0);
    env.mutedSystems.delete("sys-1");
    await env.mute.ended({ muteId: "mw-1" });
    await env.mute.ended({ muteId: "mw-1" }); // repeated end: no second message
    await env.drain();
    expect(env.sent.map((s) => s.message)).toEqual(["still-open"]);
  });

  it("a mute ending for a problem that already closed sends nothing", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    env.mutedSystems.add("sys-1");
    await env.health.report({
      key: systemKey,
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Short blip",
      evidence: { failingChecks: ["x"] },
      observedAt: now.value,
    });
    now.value = new Date(now.value.getTime() + MIN);
    await env.health.report({
      key: systemKey,
      condition: "clear",
      severity: "error",
      title: "Short blip",
      evidence: { failingChecks: [] },
      observedAt: now.value,
    });
    await env.advance(5 * MIN);
    env.mutedSystems.delete("sys-1");
    await env.mute.ended({ muteId: "mw-1" });
    await env.drain();
    expect(env.sent).toHaveLength(0);
  });

  it("GUARD: the hot queries use their indexes", async () => {
    const client = await pool.connect();
    try {
      // The planner chooses by the table's statistics. A just-truncated table has
      // none (an assumed 10 pages), where every partial index costs about the
      // same and the pick is arbitrary: the guard then failed depending on what
      // ran before it. Give it a table that looks like production (many keys,
      // most closed, a few open with a close time) and fresh statistics.
      await client.query(`
        INSERT INTO problems (kind_id, dedupe_key, key, gate_id, state, severity, title, opened_at, last_bad_at,
                              close_at, closed_at, recovery_ms, evidence_at_open, evidence_latest, observed_at)
        SELECT 'kind-' || (i % 7), 'key-' || i, '{}'::jsonb, 'gate-' || (i % 50), 'open', 'error', 'seeded',
               now() - make_interval(secs => i), now(), 
               CASE WHEN i % 20 = 0 THEN now() + make_interval(secs => i) END,
               CASE WHEN i % 20 = 0 THEN NULL ELSE now() END,
               60000, '{}'::jsonb, '{}'::jsonb, now()
        FROM generate_series(1, 4000) AS i`);
      await client.query("ANALYZE problems");
      await client.query("SET enable_seqscan = off");
      const plan = async (query: string, params: unknown[]) => {
        const res = await client.query(`EXPLAIN ${query}`, params);
        return res.rows.map((r: Record<string, string>) => Object.values(r)[0]).join("\n");
      };
      expect(
        await plan(
          `SELECT id FROM problems WHERE kind_id = $1 AND dedupe_key = $2 AND closed_at IS NULL`,
          ["k", "d"],
        ),
      ).toMatch(/problems_active_key_uq|problems_key_closed_idx/);
      expect(
        await plan(`SELECT id FROM problems WHERE closed_at IS NULL AND close_at <= $1 ORDER BY close_at LIMIT 500`, [new Date()]),
      ).toContain("problems_close_at_idx");
      expect(
        await plan(`SELECT problem_id FROM problem_links WHERE link_type_id = $1 AND object_id = $2`, [
          "t",
          "o",
        ]),
      ).toContain("problem_links_object_idx");
    } finally {
      client.release();
    }
  });
});
