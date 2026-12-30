/**
 * Integration test (real Postgres) for the SloService query layer.
 *
 * These pin the SQL whose CORRECTNESS is the risk, not the surrounding branch
 * logic: the `getDowntimeForWindow` overlap predicate (which rows reach the
 * pure window aggregator) and the attribution-scoped open-event filters.
 * `createMockDb()` returns canned empty results, so it can only prove the
 * caller's branch logic - it cannot prove the WHERE clause selects the right
 * rows. The pure clamp math itself is covered by `downtime-window.test.ts`;
 * this suite covers the SELECT that feeds it.
 *
 * Gated behind `CHECKSTACK_IT=1` (via `isIntegrationEnabled()`), so the default
 * `bun test` lane skips the whole suite. The `integration` CI job sets the flag
 * and provides a Postgres service container; the connection comes from
 * `CHECKSTACK_IT_PG_URL`. See `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { CreateSloObjectiveInputSchema } from "@checkstack/slo-common";
import * as schema from "./schema";
import { sloDowntimeEvents } from "./schema";
import { SloService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

/** A fixed window so overlap assertions are deterministic. */
const WINDOW_START = new Date("2026-01-10T00:00:00.000Z");
const WINDOW_END = new Date("2026-01-20T00:00:00.000Z");
const MINUTE = 60_000;

describe.skipIf(!isIntegrationEnabled())("SloService (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: SloService;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    service = new SloService(testDb.db);
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  /** Create an objective (and its 1:1 streak) for a fresh system. */
  async function seedObjective(systemId: string): Promise<string> {
    // Parse through the schema so the defaulted fields (dependencyExclusion,
    // excludedDependencyIds, burnRateThresholds) are populated.
    const input = CreateSloObjectiveInputSchema.parse({
      systemId,
      target: 99.9,
      windowDays: 30,
    });
    const objective = await service.createObjective({ input });
    return objective.id;
  }

  it("finds the open downtimes a changed dependency may explain, and no others", async () => {
    const [downstream, listing, unrelated, upstream] = Array.from(
      { length: 4 },
      () => `sys-${crypto.randomUUID()}`,
    ) as [string, string, string, string];
    const create = async ({
      systemId,
      excludedDependencyIds,
      endTime = null,
    }: {
      systemId: string;
      excludedDependencyIds?: string[];
      endTime?: Date | null;
    }) => {
      const { id } = await service.createObjective({
        input: CreateSloObjectiveInputSchema.parse({
          systemId,
          target: 99.9,
          windowDays: 30,
          excludedDependencyIds,
        }),
      });
      await testDb.db.insert(sloDowntimeEvents).values({
        id: crypto.randomUUID(),
        objectiveId: id,
        systemId,
        startTime: WINDOW_START,
        endTime,
        attributionType: "self",
      });
      return id;
    };
    const expected = [
      await create({ systemId: downstream }),
      await create({ systemId: listing, excludedDependencyIds: ["x", upstream] }),
    ];
    await create({ systemId: unrelated, excludedDependencyIds: ["x"] });
    await create({ systemId: downstream, endTime: WINDOW_END });
    const read = async (downstreamSystemIds: string[]) =>
      (
        await service.listObjectivesWithOpenDowntimeAffectedBy({
          upstreamSystemId: upstream,
          downstreamSystemIds,
        })
      ).map(({ id }) => id);

    expect((await read([downstream])).toSorted()).toEqual(expected.toSorted());
    expect(await read([])).toEqual(expected.slice(1));
  });

  describe("getDowntimeForWindow (overlap predicate)", () => {
    it("includes a closed event that began before the window but overlaps it", async () => {
      const objectiveId = await seedObjective(`sys-${crypto.randomUUID()}`);

      // 60 minutes of downtime, but only the 30 minutes from WINDOW_START fall
      // inside the window (it began 30 min before the window opened).
      await testDb.db.insert(sloDowntimeEvents).values({
        id: crypto.randomUUID(),
        objectiveId,
        systemId: "ignored",
        startTime: new Date(WINDOW_START.getTime() - 30 * MINUTE),
        endTime: new Date(WINDOW_START.getTime() + 30 * MINUTE),
        attributionType: "self",
      });

      const result = await service.getDowntimeForWindow({
        objectiveId,
        windowStart: WINDOW_START,
        windowEnd: WINDOW_END,
        includeOpen: false,
      });

      // Only the in-window 30 minutes are counted, not the full 60.
      expect(result.totalMinutes).toBeCloseTo(30, 5);
      expect(result.selfMinutes).toBeCloseTo(30, 5);
      expect(result.upstreamMinutes).toBe(0);
    });

    it("excludes a closed event entirely outside the window", async () => {
      const objectiveId = await seedObjective(`sys-${crypto.randomUUID()}`);

      // Ends before the window starts: the overlap predicate must drop it.
      await testDb.db.insert(sloDowntimeEvents).values({
        id: crypto.randomUUID(),
        objectiveId,
        systemId: "ignored",
        startTime: new Date(WINDOW_START.getTime() - 120 * MINUTE),
        endTime: new Date(WINDOW_START.getTime() - 60 * MINUTE),
        attributionType: "self",
      });

      const result = await service.getDowntimeForWindow({
        objectiveId,
        windowStart: WINDOW_START,
        windowEnd: WINDOW_END,
        includeOpen: false,
      });

      expect(result.totalMinutes).toBe(0);
      expect(result.entries).toHaveLength(0);
    });

    it("counts open events only when includeOpen is true", async () => {
      const objectiveId = await seedObjective(`sys-${crypto.randomUUID()}`);

      // Open event (no endTime) that started inside the window.
      await testDb.db.insert(sloDowntimeEvents).values({
        id: crypto.randomUUID(),
        objectiveId,
        systemId: "ignored",
        startTime: new Date(WINDOW_START.getTime() + 60 * MINUTE),
        endTime: null,
        attributionType: "self",
      });

      const excluded = await service.getDowntimeForWindow({
        objectiveId,
        windowStart: WINDOW_START,
        windowEnd: WINDOW_END,
        includeOpen: false,
      });
      // The open row is filtered out of the SQL entirely when includeOpen=false.
      expect(excluded.totalMinutes).toBe(0);

      const included = await service.getDowntimeForWindow({
        objectiveId,
        windowStart: WINDOW_START,
        windowEnd: WINDOW_END,
        includeOpen: true,
      });
      // With includeOpen=true the open row is selected and clamped to the window.
      expect(included.totalMinutes).toBeGreaterThan(0);
      expect(included.selfMinutes).toBe(included.totalMinutes);
    });

    it("scopes by objectiveId so another objective's downtime never leaks in", async () => {
      const objectiveA = await seedObjective(`sys-${crypto.randomUUID()}`);
      const objectiveB = await seedObjective(`sys-${crypto.randomUUID()}`);

      await testDb.db.insert(sloDowntimeEvents).values({
        id: crypto.randomUUID(),
        objectiveId: objectiveB,
        systemId: "ignored",
        startTime: new Date(WINDOW_START.getTime() + MINUTE),
        endTime: new Date(WINDOW_START.getTime() + 11 * MINUTE),
        attributionType: "self",
      });

      const result = await service.getDowntimeForWindow({
        objectiveId: objectiveA,
        windowStart: WINDOW_START,
        windowEnd: WINDOW_END,
        includeOpen: false,
      });

      expect(result.totalMinutes).toBe(0);
    });
  });

  describe("hasDowntimeAt", () => {
    it("finds an open event, one that covers the moment and one that began then", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const objectiveId = await seedObjective(systemId);
      const at = (minutes: number) => new Date(WINDOW_START.getTime() + minutes * MINUTE);
      const has = (minutes: number) => service.hasDowntimeAt({ objectiveId, at: at(minutes) });

      expect(await has(10)).toBe(false);
      const event = await service.openDowntimeEvent({
        objectiveId,
        systemId,
        startTime: at(10),
        attributionType: "self",
      });
      expect(event.startTime).toEqual(at(10));
      // An open event covers everything: only one may be open.
      expect(await has(5)).toBe(true);
      await service.closeDowntimeEvent({ id: event.id, endTime: at(20) });

      expect(await has(5)).toBe(false);
      expect(await has(10)).toBe(true);
      expect(await has(15)).toBe(true);
      expect(await has(20)).toBe(false);
    });
  });

  describe("splitDowntimeEvent", () => {
    it("ends the event and starts one with the new cause and the same source", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const objectiveId = await seedObjective(systemId);
      const at = new Date(WINDOW_START.getTime() + 30 * MINUTE);
      const { id } = await service.openDowntimeEvent({
        objectiveId,
        systemId,
        startTime: WINDOW_START,
        attributionType: "self",
        source: "incident",
      });
      const cause = { attributionType: "upstream", upstreamSystemId: "database" } as const;

      expect(await service.splitDowntimeEvent({ id, at, ...cause })).toBe(true);
      const [second, first] = await service.getRecentDowntimeEvents({ objectiveId, limit: 5 });
      expect(first).toMatchObject({ id, endTime: at, durationSeconds: 1800, attributionType: "self" });
      expect(second).toMatchObject({ startTime: at, endTime: null, source: "incident", ...cause });

      // The first part is closed: a second worker changes nothing.
      expect(await service.splitDowntimeEvent({ id, at, ...cause })).toBe(false);
      // A change from before the event began applies to all of it.
      expect(
        await service.splitDowntimeEvent({
          id: second!.id,
          at: WINDOW_START,
          attributionType: "self",
          upstreamSystemId: null,
        }),
      ).toBe(true);
      const events = await service.getRecentDowntimeEvents({ objectiveId, limit: 5 });
      expect(events).toHaveLength(2);
      expect(events[0]).toMatchObject({ attributionType: "self", upstreamSystemId: null, endTime: null });
    });
  });

  describe("objective lookups of the engine", () => {
    it("finds the objectives of one check and those with nothing left", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const whole = await seedObjective(systemId);
      const input = CreateSloObjectiveInputSchema.parse({
        systemId,
        healthCheckConfigurationId: "api-check",
        target: 99.9,
        windowDays: 30,
      });
      const { id } = await service.createObjective({ input });
      const found = await service.getObjectivesForCheck({
        systemId,
        configurationId: "api-check",
      });
      expect(found.map((objective) => objective.id)).toEqual([id]);

      const evaluatedAt = new Date();
      await service.publishBudgetEvaluation({ objectiveId: whole, budgetRemainingPercent: 0, evaluatedAt });
      await service.publishBudgetEvaluation({ objectiveId: id, budgetRemainingPercent: 1, evaluatedAt });
      const exhausted = await service.listExhaustedObjectiveIds();
      expect(exhausted).toContain(whole);
      expect(exhausted).not.toContain(id);
    });
  });

  describe("updateObjective (returning-folded reload)", () => {
    it("returns the freshly-updated objective, matching a subsequent read", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const objectiveId = await seedObjective(systemId);

      const updated = await service.updateObjective({
        input: {
          id: objectiveId,
          target: 99.5,
          windowDays: 7,
          excludeMaintenanceWindows: true,
          burnRateThresholds: {
            warningPercent: 40,
            criticalPercent: 70,
            fastBurnMultiplier: 6,
          },
        },
      });

      // The value from the `.returning()` fold must equal an independent read.
      const reread = await service.getObjective({ id: objectiveId });
      expect(updated).toEqual(reread);
      // And it reflects the write, not the pre-update row.
      expect(updated?.target).toBe(99.5);
      expect(updated?.windowDays).toBe(7);
      expect(updated?.excludeMaintenanceWindows).toBe(true);
      expect(updated?.burnRateThresholds).toEqual({
        warningPercent: 40,
        criticalPercent: 70,
        fastBurnMultiplier: 6,
      });
    });

    it("returns undefined for a missing objective (no row updated)", async () => {
      const result = await service.updateObjective({
        input: { id: crypto.randomUUID(), target: 99 },
      });
      expect(result).toBeUndefined();
    });
  });

  describe("downtime source column", () => {
    it("round-trips an explicit source and defaults to healthcheck", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const objectiveId = await seedObjective(systemId);

      const incidentEvent = await service.openDowntimeEvent({
        objectiveId,
        systemId,
        attributionType: "self",
        source: "incident",
      });
      expect(incidentEvent.source).toBe("incident");

      const defaultEvent = await service.openDowntimeEvent({
        objectiveId,
        systemId,
        attributionType: "self",
      });
      expect(defaultEvent.source).toBe("healthcheck");
    });

    it("reads a NULL source row (persisted before the column existed) as healthcheck", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const objectiveId = await seedObjective(systemId);

      // Insert directly WITHOUT a source, mimicking a legacy row (column NULL).
      const legacyId = crypto.randomUUID();
      await testDb.db.insert(sloDowntimeEvents).values({
        id: legacyId,
        objectiveId,
        systemId: "ignored",
        startTime: new Date(WINDOW_START.getTime() + MINUTE),
        attributionType: "self",
      });

      const [event] = await service.getRecentDowntimeEvents({
        objectiveId,
        limit: 10,
      });
      expect(event?.id).toBe(legacyId);
      expect(event?.source).toBe("healthcheck");
    });
  });

  describe("closeDowntimeEvent endTime", () => {
    it("leaves an event that is already closed alone", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const objectiveId = await seedObjective(systemId);
      const { id } = await service.openDowntimeEvent({
        objectiveId,
        systemId,
        attributionType: "self",
      });
      expect(await service.closeDowntimeEvent({ id })).toBeDefined();
      expect(await service.closeDowntimeEvent({ id })).toBeUndefined();
    });

    it("closes at an explicit recovery time, recording the real duration", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const objectiveId = await seedObjective(systemId);
      const start = new Date(WINDOW_START.getTime());
      const recovery = new Date(start.getTime() + 90 * MINUTE);

      const event = await service.openDowntimeEvent({
        objectiveId,
        systemId,
        attributionType: "self",
      });
      // Force a known startTime so the duration is deterministic.
      await testDb.db
        .update(sloDowntimeEvents)
        .set({ startTime: start })
        .where(eq(sloDowntimeEvents.id, event.id));

      const closed = await service.closeDowntimeEvent({
        id: event.id,
        endTime: recovery,
      });

      expect(closed?.endTime?.getTime()).toBe(recovery.getTime());
      expect(closed?.durationSeconds).toBe(90 * 60);
    });

    it("clamps an endTime before the startTime to zero duration (never negative)", async () => {
      const systemId = `sys-${crypto.randomUUID()}`;
      const objectiveId = await seedObjective(systemId);
      const start = new Date(WINDOW_START.getTime());

      const event = await service.openDowntimeEvent({
        objectiveId,
        systemId,
        attributionType: "self",
      });
      await testDb.db
        .update(sloDowntimeEvents)
        .set({ startTime: start })
        .where(eq(sloDowntimeEvents.id, event.id));

      const closed = await service.closeDowntimeEvent({
        id: event.id,
        endTime: new Date(start.getTime() - 5 * MINUTE),
      });

      expect(closed?.endTime?.getTime()).toBe(start.getTime());
      expect(closed?.durationSeconds).toBe(0);
    });
  });

  it("records a day once, however often the job is delivered", async () => {
    const objectiveId = await seedObjective(`sys-${crypto.randomUUID()}`);
    const snapshot = {
      objectiveId,
      date: new Date("2026-01-15T00:00:00.000Z"),
      availabilityPercent: 100,
      budgetConsumedMinutes: 0,
      budgetRemainingPercent: 100,
      burnRate: null,
      streakDays: 0,
    };
    const results = await Promise.all([
      service.recordDay({ snapshot, streak: "increment" }),
      service.recordDay({ snapshot, streak: "increment" }),
    ]);
    expect(results.map((r) => r.recorded).toSorted()).toEqual([false, true]);
    expect(await service.getStreak({ objectiveId })).toMatchObject({
      currentStreak: 1,
      bestStreak: 1,
    });
    await service.recordDay({
      snapshot: { ...snapshot, date: new Date("2026-01-16T00:00:00.000Z") },
      streak: "reset",
    });
    const streak = await service.getStreak({ objectiveId });
    expect(streak).toMatchObject({ currentStreak: 0, bestStreak: 1 });
    expect(streak?.bestStreakEnd).toBeInstanceOf(Date);
  });

  it("keeps one snapshot of each day when the unique index is added", async () => {
    const objectiveId = await seedObjective(`sys-${crypto.randomUUID()}`);
    await testDb.pool.query("DROP INDEX slo_daily_snapshots_objective_date_unique");
    await testDb.pool.query(
      "CREATE INDEX slo_daily_snapshots_objective_date_idx ON slo_daily_snapshots (objective_id, date)",
    );
    for (const id of ["a", "b", "c"]) {
      await testDb.pool.query(
        `INSERT INTO slo_daily_snapshots (id, objective_id, date, availability_percent,
           budget_consumed_minutes, budget_remaining_percent)
         VALUES ($1, $2, '2026-01-15', 100, 0, 100)`,
        [`${objectiveId}-${id}`, objectiveId],
      );
    }
    const folder = migrationsFolder;
    const file = readdirSync(folder).find((name) => name.startsWith("0005_"))!;
    for (const statement of readFileSync(resolve(folder, file), "utf8").split("--> statement-breakpoint")) {
      await testDb.pool.query(statement);
    }
    const { rows } = await testDb.pool.query(
      "SELECT id FROM slo_daily_snapshots WHERE objective_id = $1",
      [objectiveId],
    );
    expect(rows).toHaveLength(1);
  });
});
