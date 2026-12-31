/**
 * Integration test (real Postgres) of the stored channel filter: no choice
 * until one is made, also for a delivery preference row that existed before,
 * and kept over every other save of the row.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { ChannelFilter } from "@checkstack/notification-common";
import { createScheduleStore } from "./delivery-stores";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const PHONE = "voice.voice";
const ON_CALL: ChannelFilter = { send: "on-call", minImportance: "info", includeRecoveries: false };

describe.skipIf(!isIntegrationEnabled())("channel filter (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("is absent for an existing row and kept over other saves", async () => {
    const store = createScheduleStore({ db: testDb.db });
    const prefs = { mode: "hourly", dailyAt: "09:00", respectQuietHours: true } as const;
    const read = async () => {
      const found = (await store.loadForUsers({ userIds: ["u1"] })).get("u1");
      return { filter: found?.filters.get(PHONE), mode: found?.channels.get(PHONE)?.mode };
    };
    await store.setChannel({ userId: "u1", strategyQualifiedId: PHONE, prefs });
    expect(await read()).toEqual({ filter: undefined, mode: "hourly" });

    await store.setFilter({ userId: "u1", strategyQualifiedId: PHONE, filter: ON_CALL });
    expect(await read()).toEqual({ filter: ON_CALL, mode: "hourly" });

    await store.setChannel({ userId: "u1", strategyQualifiedId: PHONE, prefs: { ...prefs, mode: "daily" } });
    expect(await read()).toEqual({ filter: ON_CALL, mode: "daily" });

    await store.setFilter({ userId: "u1", strategyQualifiedId: PHONE, filter: null });
    expect(await read()).toEqual({ filter: undefined, mode: "daily" });
  });

  it("creates the row with the default delivery mode, and ignores an unreadable value", async () => {
    const store = createScheduleStore({ db: testDb.db });
    await store.setFilter({ userId: "u2", strategyQualifiedId: PHONE, filter: ON_CALL });
    const created = (await store.loadForUsers({ userIds: ["u2"] })).get("u2");
    expect(created?.channels.get(PHONE)).toEqual({ mode: "instant", dailyAt: "09:00", respectQuietHours: true });

    await testDb.db.update(schema.notificationChannelDeliveryPrefs).set({
      filter: { send: "pages" } as unknown as ChannelFilter,
    });
    const broken = (await store.loadForUsers({ userIds: ["u2"] })).get("u2");
    expect(broken?.filters.has(PHONE)).toBe(false);
  });

  it("finds the highest importance of what came before about the same thing", async () => {
    const store = createScheduleStore({ db: testDb.db });
    const insert = async (row: { userId: string; key: string | null; importance: string; minute: number }) => {
      const [stored] = await testDb.db
        .insert(schema.notifications)
        .values({
          userId: row.userId,
          title: "t",
          body: "b",
          collapseKey: row.key,
          importance: row.importance,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, row.minute)),
        })
        .returning({ id: schema.notifications.id });
      if (!stored) throw new Error("not inserted");
      return stored.id;
    };
    const first = await insert({ userId: "u1", key: "a", importance: "critical", minute: 0 });
    await insert({ userId: "u1", key: "a", importance: "warning", minute: 1 });
    await insert({ userId: "u2", key: "b", importance: "critical", minute: 0 });
    const over = await insert({ userId: "u1", key: "a", importance: "info", minute: 2 });
    const alone = await insert({ userId: "u1", key: "b", importance: "info", minute: 2 });
    const keyless = await insert({ userId: "u1", key: null, importance: "info", minute: 2 });
    expect(await store.peakImportance({ notificationId: over })).toBe("critical");
    expect(await store.peakImportance({ notificationId: first })).toBeUndefined();
    expect(await store.peakImportance({ notificationId: alone })).toBeUndefined();
    expect(await store.peakImportance({ notificationId: keyless })).toBeUndefined();
  });
});
