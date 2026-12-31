import { type NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/common";
import { notificationContract } from "@checkstack/notification-common";
import { createUserFanOut, FAN_OUT_STALE_AFTER_MS, resumeFanOuts } from "./fan-out";
import { FAN_OUT_LEASE_MS } from "./fan-out-store";
import { NO_CHANNEL_DELIVERY_ID } from "@checkstack/notification-common";
import { createNotifyUsers, importanceOf } from "./notify-users";
import { createMemoryFanOutStore } from "./test-doubles";

const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as unknown as Logger;

const strategies = [
  { qualifiedId: "x.chat", label: "Chat" },
  { qualifiedId: "x.phone", label: "Phone" },
];

function setup({ channels = ["x.chat"] }: { channels?: string[] } = {}) {
  let now = new Date("2030-01-01T00:00:00Z");
  const clock = () => now;
  const sent: Array<{
    userId: string;
    channel: string;
    notification: Record<string, unknown>;
  }> = [];
  const attempts: Array<{
    notificationId: string;
    strategyQualifiedId: string;
    status: "success" | "failure";
    errorMessage: string | null;
  }> = [];
  const store = createMemoryFanOutStore({
    settled: async ({ notificationId }) =>
      new Set(
        attempts
          .filter((a) => a.notificationId === notificationId)
          .map((a) => a.strategyQualifiedId),
      ),
  });
  /** Errors the next calls meet, by what they hit. */
  const faults: { preload: number; channels: Set<string>; crash: boolean; inApp: boolean; unrecorded: boolean } = {
    preload: 0,
    channels: new Set(),
    crash: false,
    inApp: false,
    unrecorded: false,
  };
  const newer = { value: false };
  const database = {
    select: () => ({ from: () => ({ where: async () => attempts }) }),
    insert: () => ({
      values: async (row: (typeof attempts)[number]) => {
        attempts.push(row);
      },
    }),
  } as never;
  const strategyRegistry = {
    getStrategies: () => strategies,
    getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) =>
      strategies.find((s) => s.qualifiedId === id),
  } as unknown as NotificationStrategyRegistry;
  const fanOut = createUserFanOut({
    database,
    store,
    logger,
    strategyRegistry,
    threads: { hasNewerMessage: async () => newer.value },
    delivery: {
      prepareFanOut: async () => ({}) as never,
      sendToUserChannels: async ({ userId, notificationId, notification, skip }) => {
        if (faults.crash) return new Promise(() => {});
        const failed: Array<{ strategyQualifiedId: string; error: string }> = [];
        const taken: string[] = [];
        for (const channel of channels) {
          if (skip?.has(channel)) continue;
          if (faults.channels.has(channel)) {
            failed.push({ strategyQualifiedId: channel, error: "db blip" });
            continue;
          }
          sent.push({ userId, channel, notification: { ...notification } });
          taken.push(channel);
          if (faults.unrecorded) continue;
          attempts.push({
            notificationId,
            strategyQualifiedId: channel,
            status: userId === "bad" ? "failure" : "success",
            errorMessage: userId === "bad" ? "boom" : null,
          });
        }
        return { failed, sent: taken };
      },
    },
    preloadStrategyConfigs: async () => {
      if (faults.preload > 0) {
        faults.preload -= 1;
        throw new Error("db blip");
      }
      return new Map(
        channels.map((id) => [id, { strategyConfig: {}, layoutConfig: {} }]),
      );
    },
    now: clock,
  });
  const notifyUsers = createNotifyUsers({
    database,
    logger,
    strategyRegistry,
    store,
    fanOut,
    userExists: async ({ userId }) => userId !== "ghost",
    onInApp: () => {
      if (faults.inApp) throw new Error("cache down");
    },
    baseUrl: () => "https://cs.example.com",
    now: clock,
  });
  const resume = () =>
    resumeFanOuts({
      store,
      users: fanOut,
      dispatchTeam: async () => ({ failedChannels: 0 }),
      logger,
      now: clock,
    });
  const later = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  return { notifyUsers, resume, later, store, sent, attempts, faults, newer };
}

const base = {
  title: "Page",
  body: "b",
  subjects: [{ kind: "system", id: "s1", name: "S" }],
  idempotencyKey: "k1",
  urgency: "page" as const,
};

describe("notifyUsers", () => {
  it("is service-only", () => {
    const meta = notificationContract.notifyUsers["~orpc"].meta as {
      userType?: string;
    };
    expect(meta.userType).toBe("service");
  });

  it("forces critical for a page and reports per-channel results", async () => {
    const { notifyUsers, store, sent } = setup();
    const out = await notifyUsers({
      ...base,
      userIds: ["a", "bad"],
      importance: "info",
      callFlowId: "flow",
      teamId: "payments",
      references: [{ kind: "problems.problem", id: "p1" }],
      timeZone: "Europe/Berlin",
    });
    expect(sent[0]?.notification.references).toEqual([
      { kind: "problems.problem", id: "p1" },
    ]);
    expect(sent[0]?.notification.timeZone).toBe("Europe/Berlin");
    expect(store.notifications.every((r) => r.importance === "critical")).toBe(true);
    expect(sent.every((s) => s.notification.urgency === "page")).toBe(true);
    expect(sent[0]?.notification.callFlowId).toBe("flow");
    expect(sent[0]?.notification.teamId).toBe("payments");
    const bad = out.notified.find((n) => n.userId === "bad");
    expect(
      bad?.deliveries.map((d) => [d.strategyQualifiedId, d.success, d.error]),
    ).toEqual([
      ["in-app", true, undefined],
      ["x.chat", false, "boom"],
    ]);
    expect(
      out.notified.find((n) => n.userId === "a")?.deliveries[1]?.strategyLabel,
    ).toBe("Chat");
  });

  it("skips unknown users and dedupes ids", async () => {
    const { notifyUsers } = setup();
    const out = await notifyUsers({ ...base, userIds: ["ghost", "a", "a"] });
    expect(out.notified.map((n) => n.userId)).toEqual(["a"]);
    expect(
      (await setup().notifyUsers({ ...base, userIds: ["ghost"] })).notified,
    ).toEqual([]);
  });

  it("a retry with the same key sends once and returns the notification again", async () => {
    const { notifyUsers, sent, store } = setup();
    const first = await notifyUsers({ ...base, userIds: ["a"] });
    const again = await notifyUsers({ ...base, userIds: ["a"] });
    expect(again).toEqual(first);
    expect(sent).toHaveLength(1);
    expect(store.rows.size).toBe(0);
  });

  it("a retry finishes a page whose first run failed before the send", async () => {
    const { notifyUsers, sent, faults } = setup();
    faults.preload = 1;
    await expect(notifyUsers({ ...base, userIds: ["a", "b"] })).rejects.toThrow("db blip");
    const again = await notifyUsers({ ...base, userIds: ["a", "b"] });
    expect(again.notified.map((n) => n.userId).toSorted()).toEqual(["a", "b"]);
    expect(sent).toHaveLength(2);
    expect(again.notified[0]?.deliveries.at(-1)?.success).toBe(true);
  });

  it("an inbox refresh that fails does not stop the page", async () => {
    const { notifyUsers, sent, faults } = setup();
    faults.inApp = true;
    await notifyUsers({ ...base, userIds: ["a"] });
    expect(sent).toHaveLength(1);
  });

  it("another pod finishes what a crash left open, once the claim runs out", async () => {
    const { notifyUsers, resume, later, sent, faults, store } = setup();
    faults.crash = true;
    void notifyUsers({ ...base, userIds: ["a"] });
    await Bun.sleep(1);
    faults.crash = false;
    // Whoever holds the claim may still be sending.
    expect(await resume()).toEqual({ resumed: 0, dropped: 0 });
    const meanwhile = await notifyUsers({ ...base, userIds: ["a"] });
    expect(meanwhile.notified[0]?.deliveries.at(-1)?.error).toContain("tries again");
    expect(sent).toHaveLength(0);
    later(FAN_OUT_LEASE_MS);
    expect(await resume()).toEqual({ resumed: 1, dropped: 0 });
    expect(sent.map((s) => [s.userId, s.notification.urgency])).toEqual([["a", "page"]]);
    expect(store.rows.size).toBe(0);
  });

  it("a channel that could not be tried is tried again, the others are not", async () => {
    const { notifyUsers, resume, later, sent, faults } = setup({
      channels: ["x.chat", "x.phone"],
    });
    faults.channels.add("x.phone");
    const out = await notifyUsers({ ...base, userIds: ["a"] });
    expect(out.notified[0]?.deliveries.map((d) => [d.strategyLabel, d.success])).toEqual([
      ["In app", true],
      ["Chat", true],
      ["Phone", false],
    ]);
    faults.channels.clear();
    later(30_000);
    await resume();
    expect(sent.map((s) => s.channel)).toEqual(["x.chat", "x.phone"]);
  });

  it("gives up after a few tries and reports the channel as failed", async () => {
    const { notifyUsers, resume, later, attempts, faults, store } = setup();
    faults.channels.add("x.chat");
    await notifyUsers({ ...base, userIds: ["a"] });
    for (let i = 0; i < 6; i++) {
      later(120_000);
      await resume();
    }
    expect(attempts.map((a) => [a.status, a.errorMessage])).toEqual([["failure", "db blip"]]);
    expect(store.rows.size).toBe(0);
  });

  it("does not send a page that was interrupted long ago", async () => {
    const { notifyUsers, resume, later, sent, faults, store } = setup();
    faults.crash = true;
    void notifyUsers({ ...base, userIds: ["a"] });
    await Bun.sleep(1);
    faults.crash = false;
    later(FAN_OUT_STALE_AFTER_MS.page + 1);
    expect(await resume()).toEqual({ resumed: 0, dropped: 1 });
    expect(sent).toHaveLength(0);
    expect(store.rows.size).toBe(0);
  });

  it("does not finish a message a newer one of the thread replaced", async () => {
    const { resume, later, sent, store, newer } = setup();
    const claim = { token: "t", now: new Date("2030-01-01T00:00:00Z") };
    await store.insertNotifications({
      notifications: [{ userId: "a", title: "Down", body: "b" }],
      payload: {
        message: { title: "Down", body: "b", importance: "critical", type: "notification" },
        thread: { key: "k", event: "start" },
      },
      claim,
    });
    newer.value = true;
    later(FAN_OUT_LEASE_MS);
    await resume();
    expect(sent).toHaveLength(0);
    expect(store.rows.size).toBe(0);
  });

  it("says so when a page reaches nobody outside the app", async () => {
    const { notifyUsers } = setup({ channels: [] });
    const out = await notifyUsers({ ...base, userIds: ["a"] });
    expect(out.notified[0]?.deliveries.at(-1)).toMatchObject({
      strategyQualifiedId: NO_CHANNEL_DELIVERY_ID,
      success: false,
    });
  });

  it("a channel that took the page without a result yet is not reported as missing", async () => {
    const { notifyUsers, faults } = setup();
    faults.unrecorded = true;
    const out = await notifyUsers({ ...base, userIds: ["a"] });
    const outside = out.notified[0]!.deliveries.slice(1);
    expect(outside.length).toBeGreaterThan(0);
    for (const delivery of outside)
      expect(delivery).toMatchObject({ success: true, pending: true });
  });

  it("does not call a page undeliverable while another call still sends it", async () => {
    const { notifyUsers, faults } = setup();
    faults.crash = true;
    void notifyUsers({ ...base, userIds: ["a"] });
    await Bun.sleep(1);
    const out = await notifyUsers({ ...base, userIds: ["a"] });
    expect(out.notified[0]?.deliveries.at(-1)).toMatchObject({
      success: false,
      pending: true,
    });
  });

  it("normal urgency keeps the caller's importance and returns no deliveries", async () => {
    expect(importanceOf({ urgency: "normal" })).toBe("info");
    expect(importanceOf({ urgency: "normal", importance: "warning" })).toBe(
      "warning",
    );
    expect(importanceOf({ urgency: "page", importance: "info" })).toBe(
      "critical",
    );
    const { notifyUsers } = setup();
    const out = await notifyUsers({
      ...base,
      urgency: "normal",
      userIds: ["a"],
    });
    expect(out.notified[0]?.deliveries).toEqual([]);
  });
});
