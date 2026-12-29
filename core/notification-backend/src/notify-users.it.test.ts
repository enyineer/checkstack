/**
 * GUARD (real Postgres): `notifyUsers` for a PAGE reads the per-channel outcome
 * back from the `notification_delivery_attempts` rows, which the fan-out wrote
 * through the real schema. The unit test fakes the database; only a real one
 * proves that the insert (`onConflictDoNothing` on the user + idempotency
 * unique index), the `inArray(notification_id)` read-back, and the mapping of
 * `status` / `error_message` to per-user deliveries all hold, and that a
 * retried page (same key) neither re-sends nor reports a second notification.
 */
import { type NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createNotifyUsers, IN_APP_DELIVERY_ID } from "./notify-users";
import * as schema from "./schema";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as unknown as Logger;

describe.skipIf(!isIntegrationEnabled())(
  "notifyUsers delivery read-back (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    const sends: Array<{ userId: string; notificationId: string }> = [];
    // A normal (non-page) notification fans out in the BACKGROUND: `notifyUsers`
    // returns before the channel sends finish. A test that returns while a send
    // is still writing its attempt rows lets `afterAll` DROP the schema under
    // it (DROP wants AccessExclusive on the tables the insert holds, the
    // insert's FK check wants a lock the DROP already holds: `deadlock
    // detected`). So every send registers here, and a test awaits the sends it
    // started before it returns.
    const sendFinished = new Map<string, PromiseWithResolvers<void>>();
    const latchFor = (userId: string) => {
      let latch = sendFinished.get(userId);
      if (!latch) {
        latch = Promise.withResolvers<void>();
        sendFinished.set(userId, latch);
      }
      return latch;
    };
    const finishedFor = (userId: string) => latchFor(userId).promise;
    const markFinished = (userId: string) => latchFor(userId).resolve();

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
    });
    afterAll(async () => {
      await testDb.dispose();
    });

    function build() {
      const phone = { qualifiedId: "voice.call", label: "Phone call" };
      const chat = { qualifiedId: "chat.send", label: "Chat" };
      const strategies = [phone, chat];
      const registry = {
        getStrategies: () => strategies,
        getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) =>
          strategies.find((s) => s.qualifiedId === id),
      } as unknown as NotificationStrategyRegistry;
      const db = testDb.db as unknown as SafeDatabase<typeof schema>;
      return createNotifyUsers({
        database: db,
        logger,
        strategyRegistry: registry,
        // The real fan-out records one attempt row per channel; do the same
        // through the real schema, failing the phone for "unreachable".
        delivery: {
          prepareFanOut: async () => ({}) as never,
          sendToUserChannels: async ({ userId, notificationId }) => {
            sends.push({ userId, notificationId });
            try {
              await testDb.db
                .insert(schema.notificationDeliveryAttempts)
                .values([
                  {
                    notificationId,
                    strategyQualifiedId: "chat.send",
                    status: "success",
                    durationMs: 12,
                  },
                  {
                    notificationId,
                    strategyQualifiedId: "voice.call",
                    status: userId === "unreachable" ? "failure" : "success",
                    errorMessage: userId === "unreachable" ? "no answer" : null,
                    durationMs: 3000,
                  },
                ]);
            } finally {
              markFinished(userId);
            }
          },
        },
        preloadStrategyConfigs: async () =>
          new Map([
            ["voice.call", { strategyConfig: {}, layoutConfig: {} }],
            ["chat.send", { strategyConfig: {}, layoutConfig: {} }],
          ]),
        userExists: async ({ userId }) => userId !== "ghost",
        onInApp: () => {},
        baseUrl: () => "https://cs.example.com",
      });
    }

    const page = {
      title: "Page",
      body: "Checkout is down",
      urgency: "page" as const,
      subjects: [{ kind: "system", id: "s1", name: "Checkout" }],
    };

    it("reports each user's channels from the stored attempt rows, failures with their error", async () => {
      const notifyUsers = build();
      const out = await notifyUsers({
        ...page,
        userIds: ["alice", "unreachable", "ghost"],
        idempotencyKey: "page-1",
      });
      expect(out.notified.map((n) => n.userId).toSorted()).toEqual([
        "alice",
        "unreachable",
      ]);
      const summary = (userId: string) =>
        out.notified
          .find((n) => n.userId === userId)
          ?.deliveries.map((d) => [
            d.strategyQualifiedId,
            d.strategyLabel,
            d.success,
            d.error,
          ])
          .toSorted((a, b) => String(a[0]).localeCompare(String(b[0])));
      expect(summary("alice")).toEqual([
        ["chat.send", "Chat", true, undefined],
        [IN_APP_DELIVERY_ID, "In app", true, undefined],
        ["voice.call", "Phone call", true, undefined],
      ]);
      expect(summary("unreachable")).toEqual([
        ["chat.send", "Chat", true, undefined],
        [IN_APP_DELIVERY_ID, "In app", true, undefined],
        ["voice.call", "Phone call", false, "no answer"],
      ]);
      // A user's result never carries another user's attempts.
      const ids = out.notified.map((n) => n.notificationId);
      expect(new Set(ids).size).toBe(2);
      // The notification rows are critical (a page is never lower).
      const rows = await testDb.db.select().from(schema.notifications);
      expect(
        rows
          .filter((r) => r.idempotencyKey === "page-1")
          .every((r) => r.importance === "critical"),
      ).toBe(true);
    });

    it("a caller that chose the ids gets them, the others are generated", async () => {
      const notifyUsers = build();
      const chosen = crypto.randomUUID();
      const send = () =>
        notifyUsers({
          ...page,
          userIds: ["alice", "bob"],
          idempotencyKey: "page-ids",
          notificationIds: { alice: chosen },
        });
      const { notified } = await send();
      const idOf = (userId: string) =>
        notified.find((n) => n.userId === userId)?.notificationId;
      expect(idOf("alice")).toBe(chosen);
      expect(idOf("bob")).toMatch(/^[0-9a-f-]{36}$/);
      expect(idOf("bob")).not.toBe(chosen);
      // The same again is no failure and sends nothing.
      expect((await send()).notified).toEqual([]);
    });

    it("a retried page (same key) sends nothing again and reports no second notification", async () => {
      const notifyUsers = build();
      const before = sends.length;
      const first = await notifyUsers({
        ...page,
        userIds: ["bob"],
        idempotencyKey: "page-2",
      });
      expect(first.notified).toHaveLength(1);
      expect(sends.length).toBe(before + 1);
      const retry = await notifyUsers({
        ...page,
        userIds: ["bob"],
        idempotencyKey: "page-2",
      });
      expect(retry.notified).toEqual([]);
      expect(sends.length).toBe(before + 1);
    });

    it("a normal (non-page) notification returns no deliveries and reads no attempts", async () => {
      const notifyUsers = build();
      const out = await notifyUsers({
        ...page,
        urgency: "normal",
        userIds: ["carol"],
        idempotencyKey: "normal-1",
      });
      expect(out.notified).toHaveLength(1);
      expect(out.notified[0]?.deliveries).toEqual([]);
      // Let the background fan-out finish writing before the suite tears the
      // schema down, and prove it really ran (not just that nothing broke).
      await finishedFor("carol");
      const written = await testDb.pool.query(
        "SELECT count(*)::int AS n FROM notification_delivery_attempts WHERE notification_id = $1",
        [out.notified[0]?.notificationId],
      );
      expect(written.rows[0]?.n).toBe(2);
    });
  },
);
