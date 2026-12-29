/**
 * The Home reads of the problems platform against a REAL Postgres: the
 * `changedSince` and `withoutSystem` list filters, and `listRecurringProblems`
 * (grouping, ordering, window, read filtering before aggregation, indexes).
 *
 * Gated on CHECKSTACK_IT (shared compose Postgres), like the other
 * `*.it.test.ts` files.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import type { AuthUser } from "@checkstack/backend-api";
import { EMPTY_READ_SCOPE } from "@checkstack/common";
import {
  fixtureHealthKind,
  fixtureSatelliteKind,
  fixtureScopeOf,
  fixtureSystemType,
  leakMatrixCallers,
  type FixtureCaller, fixtureStory, fixtureCondition } from "@checkstack/problems-common/testing";
import * as schema from "./schema";
import { createProblemsRegistry } from "./registry";
import { createProblemsService } from "./service";
import { createProblemStore, type ProblemsDb } from "./store";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

let testDb: TestDb<typeof schema>;
let db: ProblemsDb;
let pool: TestDb<typeof schema>["pool"];

const callersByUserId = new Map(leakMatrixCallers.map(({ caller }) => [caller.name, caller]));
const fakeAuth = {
  resolveReadScope: async ({ userId, objectType }: { userId?: string; objectType: string }) => {
    const caller = userId ? callersByUserId.get(userId) : undefined;
    if (!caller || objectType !== fixtureSystemType) return EMPTY_READ_SCOPE;
    return fixtureScopeOf({ caller });
  },
};
const service$ = { type: "service", pluginId: "test" } as const satisfies AuthUser;

function userOf({ caller }: { caller: FixtureCaller }): AuthUser {
  if (caller.isService) return service$;
  return { type: "user", id: caller.name, accessRules: caller.rules.map((r) => r.qualifiedId) };
}

function setup({ now }: { now: { value: Date } }) {
  const registry = createProblemsRegistry();
  const service = createProblemsService({ registry });
  const register = (kind: typeof fixtureHealthKind) => {
    registry.addKind({ kind, pluginId: kind.ownerPluginId, registration: {} });
    return service.kindHandle(kind, {});
  };
  const health = register(fixtureHealthKind);
  registry.addKind({ kind: fixtureSatelliteKind, pluginId: fixtureSatelliteKind.ownerPluginId, registration: {} });
  const satellite = service.kindHandle(fixtureSatelliteKind, {});
  const store = createProblemStore({ db });
  service.attachRuntime({
    store,
    announceRemoved: async () => {},
    auth: fakeAuth,
    now: () => now.value,
    logger: { warn: () => {}, debug: () => {} },
    userNames: async ({ ids }) => new Map(ids.map((id) => [id, id] as const)),
    scheduleTimer: async () => {},
    scheduleDispatch: async () => {},
  });
  /** Advance the clock and fire every due close timer (what the timer job does). */
  const advance = async (ms: number) => {
    now.value = new Date(now.value.getTime() + ms);
    for (const id of await store.dueProblemIds({ now: now.value, limit: 100 })) {
      await store.fireTimer({ problemId: id, now: now.value });
    }
  };
  return { service, health, satellite, advance };
}

/** One already-closed or open occurrence of a key, written directly (history seeding). */
async function seedOccurrence({
  kindId,
  dedupeKey,
  systemId,
  openedAt,
  closedAt,
  title = "Checkout failing",
}: {
  kindId: string;
  dedupeKey: string;
  systemId: string | null;
  openedAt: Date;
  closedAt: Date | null;
  title?: string;
}) {
  await pool.query(
    `INSERT INTO problems (kind_id, dedupe_key, key, gate_id, system_id, state, severity, title,
       opened_at, last_bad_at, closed_at, occurrence, recovery_ms, evidence_at_open, evidence_latest, observed_at)
     VALUES ($1, $2, '{}'::jsonb, $3, $4, $5, 'error', $6, $7, $7, $8, 1, 120000, '{}'::jsonb, '{}'::jsonb, $7)`,
    [kindId, dedupeKey, systemId ?? "gate", systemId, closedAt ? "closed" : "open", title, openedAt, closedAt],
  );
}

describe.skipIf(!isIntegrationEnabled())("problems Home reads (Postgres)", () => {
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

  const T0 = new Date("2026-06-01T00:00:00Z");
  const report = ({
    env,
    systemId,
    condition,
    severity,
    at,
  }: {
    env: ReturnType<typeof setup>;
    systemId: string;
    condition: "bad" | "clear";
    severity: "error" | "critical";
    at: Date;
  }) =>
    env.health.report({
      key: { systemId, environmentId: null },
      ...fixtureCondition(condition),
      severity,
      title: `Checkout failing on ${systemId}`,
      evidence: { failingChecks: condition === "bad" ? ["http"] : [] },
      observedAt: at,
    });

  describe("changedSince", () => {
    it("lists problems that opened, escalated, recovered or flapped since the time, and not the unchanged ones", async () => {
      const now = { value: T0 };
      const env = setup({ now });
      // quiet: opened at T0 and never touched again.
      await report({ env, systemId: "quiet", condition: "bad", severity: "error", at: now.value });
      // escalated: opened at T0, escalated at T0 + 2h.
      await report({ env, systemId: "escalated", condition: "bad", severity: "error", at: now.value });
      // recovered: opened at T0, healthy again, closed at T0 + 2h + 3 min.
      await report({ env, systemId: "recovered", condition: "bad", severity: "error", at: now.value });
      // flapped: opened and closed early, came back at T0 + 40 min (reopened as flapping).
      await report({ env, systemId: "flapped", condition: "bad", severity: "error", at: now.value });
      await report({ env, systemId: "flapped", condition: "clear", severity: "error", at: new Date(T0.getTime() + MIN) });
      await env.advance(10 * MIN);
      // Back within the flap window (1 h) of its close: the same problem reopens as flapping.
      now.value = new Date(T0.getTime() + 40 * MIN);
      await report({ env, systemId: "flapped", condition: "bad", severity: "error", at: now.value });
      now.value = new Date(T0.getTime() + 2 * HOUR);
      await report({ env, systemId: "escalated", condition: "bad", severity: "critical", at: now.value });
      await report({ env, systemId: "recovered", condition: "clear", severity: "error", at: now.value });
      await env.advance(3 * MIN);

      const since = new Date(T0.getTime() + 30 * MIN);
      const states = ["open", "recovering", "flapping", "closed"] as const;
      const titles = async (input: Parameters<typeof env.service.listProblems>[0]["input"]) =>
        (await env.service.listProblems({ user: service$, auth: fakeAuth, input })).problems
          .map((p) => p.systemId)
          .toSorted();

      expect(
        await titles({ states: [...states], changedSince: since, limit: 50, offset: 0 }),
      ).toEqual(["escalated", "flapped", "recovered"]);
      // Without changedSince every problem is listed, including the quiet one.
      expect(await titles({ states: [...states], limit: 50, offset: 0 })).toEqual([
        "escalated",
        "flapped",
        "quiet",
        "recovered",
      ]);
      // The default states keep the semantics: only active problems, so the
      // recovered (closed) one drops out.
      expect(await titles({ changedSince: since, limit: 50, offset: 0 })).toEqual(["escalated", "flapped"]);
      // A time before everything: everything opened since then.
      expect(
        await titles({ states: [...states], changedSince: new Date(T0.getTime() - MIN), limit: 50, offset: 0 }),
      ).toHaveLength(4);
      // A time after the last change: nothing.
      expect(
        await titles({ states: [...states], changedSince: new Date(T0.getTime() + 3 * HOUR), limit: 50, offset: 0 }),
      ).toEqual([]);
    });

    it("applies the per-kind read filter before counting", async () => {
      const now = { value: T0 };
      const env = setup({ now });
      await report({ env, systemId: "system-s", condition: "bad", severity: "error", at: now.value });
      await report({ env, systemId: "other", condition: "bad", severity: "error", at: now.value });
      for (const { caller, expected } of leakMatrixCallers) {
        const page = await env.service.listProblems({
          user: userOf({ caller }),
          auth: fakeAuth,
          input: { changedSince: new Date(T0.getTime() - MIN), limit: 50, offset: 0 },
        });
        const sawSystemS = page.problems.some((p) => p.systemId === "system-s");
        expect({ caller: caller.name, sawSystemS }).toEqual({
          caller: caller.name,
          sawSystemS: expected.includes(fixtureHealthKind.id),
        });
        const sawOther = page.problems.some((p) => p.systemId === "other");
        expect({ caller: caller.name, sawOther }).toEqual({
          caller: caller.name,
          sawOther: caller.isService === true || caller.rules.some((r) => r.qualifiedId.endsWith("system.read")),
        });
      }
    });

    it("GUARD: the changed-since predicate is served by the time indexes", async () => {
      const client = await pool.connect();
      try {
        await client.query("SET enable_seqscan = off");
        const since = new Date();
        const plan = async (query: string) =>
          (await client.query(`EXPLAIN ${query}`, [since])).rows
            .map((r: Record<string, string>) => Object.values(r)[0])
            .join("\n");
        expect(await plan(`SELECT problem_id FROM problem_events WHERE at >= $1`)).toContain("problem_events_at_idx");
        expect(await plan(`SELECT id FROM problems WHERE opened_at >= $1`)).toContain("problems_opened_at_idx");
      } finally {
        client.release();
      }
    });
  });

  describe("withoutSystem", () => {
    it("lists only problems that are not tied to a system", async () => {
      const now = { value: T0 };
      const env = setup({ now });
      await report({ env, systemId: "sys-1", condition: "bad", severity: "error", at: now.value });
      await env.satellite.report({
        key: { satelliteId: "sat-1" },
        condition: "bad",
        story: fixtureStory(),
        severity: "error",
        title: "Satellite sat-1 disconnected",
        evidence: { lastSeenAt: "x" },
        observedAt: now.value,
      });
      const page = await env.service.listProblems({
        user: service$,
        auth: fakeAuth,
        input: { withoutSystem: true, limit: 50, offset: 0 },
      });
      expect(page.problems.map((p) => p.title)).toEqual(["Satellite sat-1 disconnected"]);
      expect(page.total).toBe(1);
      const all = await env.service.listProblems({ user: service$, auth: fakeAuth, input: { limit: 50, offset: 0 } });
      expect(all.total).toBe(2);
    });
  });

  describe("listRecurringProblems", () => {
    const kindId = fixtureHealthKind.id;
    const seedKey = async ({
      dedupeKey,
      systemId,
      opens,
      endAt,
      title,
    }: {
      dedupeKey: string;
      systemId: string;
      opens: number;
      endAt: Date;
      title?: string;
    }) => {
      // `opens` occurrences, one per 6 hours back from `endAt`; only the last stays open.
      for (let index = 0; index < opens; index++) {
        const openedAt = new Date(endAt.getTime() - (opens - 1 - index) * 6 * HOUR);
        const last = index === opens - 1;
        await seedOccurrence({
          kindId,
          dedupeKey,
          systemId,
          openedAt,
          closedAt: last ? null : new Date(openedAt.getTime() + HOUR),
          title: last ? (title ?? `Latest ${dedupeKey}`) : `Old ${dedupeKey}`,
        });
      }
    };

    it("groups by key, applies the window and minOpens, sorts by opens then recency and links the latest", async () => {
      const now = { value: new Date(T0.getTime() + 10 * DAY) };
      const env = setup({ now });
      await seedKey({ dedupeKey: "k-often", systemId: "sys-1", opens: 5, endAt: new Date(now.value.getTime() - HOUR) });
      await seedKey({ dedupeKey: "k-recent", systemId: "sys-1", opens: 3, endAt: new Date(now.value.getTime() - 10 * MIN) });
      await seedKey({ dedupeKey: "k-older", systemId: "sys-2", opens: 3, endAt: new Date(now.value.getTime() - 5 * HOUR) });
      await seedKey({ dedupeKey: "k-twice", systemId: "sys-2", opens: 2, endAt: new Date(now.value.getTime() - HOUR) });
      // Outside a 2-day window: its opens are 9 to 7 days back.
      await seedKey({ dedupeKey: "k-ancient", systemId: "sys-1", opens: 4, endAt: new Date(now.value.getTime() - 7 * DAY) });

      const result = await env.service.listRecurringProblems({
        user: service$,
        auth: fakeAuth,
        input: { days: 2, minOpens: 3 },
      });
      expect(result.items.map((i) => [i.key, i.opens])).toEqual([
        [`${kindId}:k-often`, 5],
        [`${kindId}:k-recent`, 3],
        [`${kindId}:k-older`, 3],
      ]);
      const [often] = result.items;
      expect(often?.title).toBe("Latest k-often");
      expect(often?.lastOpenedAt).toBe(new Date(now.value.getTime() - HOUR).toISOString());
      const latest = await pool.query(
        `SELECT id FROM problems WHERE dedupe_key = 'k-often' AND closed_at IS NULL`,
      );
      expect(often?.href).toBe(`/problems/${latest.rows[0].id}`);

      // A wider window picks up the ancient key and lower minOpens the twice key.
      const wide = await env.service.listRecurringProblems({
        user: service$,
        auth: fakeAuth,
        input: { days: 30, minOpens: 2 },
      });
      expect(wide.items.map((i) => i.key)).toContain(`${kindId}:k-ancient`);
      expect(wide.items.map((i) => i.key)).toContain(`${kindId}:k-twice`);
    });

    it("narrows to systems and caps the answer at 10 items", async () => {
      const now = { value: new Date(T0.getTime() + 10 * DAY) };
      const env = setup({ now });
      for (let index = 0; index < 12; index++) {
        await seedKey({
          dedupeKey: `k-${index}`,
          systemId: index < 11 ? "sys-1" : "sys-2",
          opens: 2,
          endAt: new Date(now.value.getTime() - (index + 1) * MIN),
        });
      }
      const all = await env.service.listRecurringProblems({
        user: service$,
        auth: fakeAuth,
        input: { days: 1, minOpens: 2 },
      });
      expect(all.items).toHaveLength(10);
      // Equal opens: the most recent first.
      expect(all.items[0]?.key).toBe(`${kindId}:k-0`);
      const only2 = await env.service.listRecurringProblems({
        user: service$,
        auth: fakeAuth,
        input: { days: 1, minOpens: 2, systemIds: ["sys-2"] },
      });
      expect(only2.items.map((i) => i.key)).toEqual([`${kindId}:k-11`]);
      const none = await env.service.listRecurringProblems({
        user: service$,
        auth: fakeAuth,
        input: { days: 1, minOpens: 2, systemIds: [] },
      });
      expect(none.items).toEqual([]);
    });

    it("counts only problems the caller can read (the filter runs before the grouping)", async () => {
      const now = { value: new Date(T0.getTime() + 10 * DAY) };
      const env = setup({ now });
      await seedKey({ dedupeKey: "mine", systemId: "system-s", opens: 3, endAt: new Date(now.value.getTime() - HOUR) });
      await seedKey({ dedupeKey: "theirs", systemId: "other", opens: 4, endAt: new Date(now.value.getTime() - HOUR) });
      for (const { caller } of leakMatrixCallers) {
        const result = await env.service.listRecurringProblems({
          user: userOf({ caller }),
          auth: fakeAuth,
          input: { days: 7, minOpens: 2 },
        });
        const keys = result.items.map((i) => i.key).toSorted();
        const globalReader = caller.isService === true || caller.rules.some((r) => r.qualifiedId.endsWith("system.read"));
        const teamReader = (caller.teamSystemIds ?? []).includes("system-s");
        const expectedKeys = [
          ...(globalReader || teamReader ? [`${kindId}:mine`] : []),
          ...(globalReader ? [`${kindId}:theirs`] : []),
        ].toSorted();
        expect({ caller: caller.name, keys }).toEqual({ caller: caller.name, keys: expectedKeys });
      }
    });

    it("GUARD: the window scan is served by the opened-at index", async () => {
      const client = await pool.connect();
      try {
        await client.query("SET enable_seqscan = off");
        const res = await client.query(
          `EXPLAIN SELECT kind_id, dedupe_key, count(*) FROM problems WHERE opened_at >= $1 GROUP BY kind_id, dedupe_key HAVING count(*) >= 2`,
          [new Date()],
        );
        expect(res.rows.map((r: Record<string, string>) => Object.values(r)[0]).join("\n")).toContain(
          "problems_opened_at_idx",
        );
      } finally {
        client.release();
      }
    });
  });
});
