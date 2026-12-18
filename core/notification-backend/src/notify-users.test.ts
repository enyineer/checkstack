import { type NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { notificationContract } from "@checkstack/notification-common";
import { createNotifyUsers, importanceOf } from "./notify-users";

const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as unknown as Logger;

interface Row {
  id: string;
  userId: string;
  key: string;
  importance: string;
}

function setup() {
  const rows: Row[] = [];
  const sent: Array<{ userId: string; notification: Record<string, unknown> }> =
    [];
  const attempts: Array<{
    notificationId: string;
    strategyQualifiedId: string;
    status: "success" | "failure";
    errorMessage: string | null;
  }> = [];
  let inserting: Row[] = [];
  const database = {
    insert: () => ({
      values: (
        vals: Array<{
          userId: string;
          idempotencyKey: string;
          importance: string;
        }>,
      ) => ({
        onConflictDoNothing: () => ({
          returning: async () => {
            inserting = [];
            for (const v of vals) {
              if (
                rows.some(
                  (r) => r.userId === v.userId && r.key === v.idempotencyKey,
                )
              )
                continue;
              const row = {
                id: `n-${rows.length + 1}`,
                userId: v.userId,
                key: v.idempotencyKey,
                importance: v.importance,
              };
              rows.push(row);
              inserting.push(row);
            }
            return inserting.map((r) => ({ id: r.id, userId: r.userId }));
          },
        }),
      }),
    }),
    select: () => ({ from: () => ({ where: async () => attempts }) }),
  } as never;
  const strategy = { qualifiedId: "x.chat", label: "Chat" };
  const registry = {
    getStrategies: () => [strategy],
    getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) =>
      id === "x.chat" ? strategy : undefined,
  } as unknown as NotificationStrategyRegistry;
  const notifyUsers = createNotifyUsers({
    database,
    logger,
    strategyRegistry: registry,
    delivery: {
      prepareFanOut: async () => ({}) as never,
      sendToUserChannels: async ({ userId, notificationId, notification }) => {
        sent.push({ userId, notification: notification as never });
        attempts.push({
          notificationId,
          strategyQualifiedId: "x.chat",
          status: userId === "bad" ? "failure" : "success",
          errorMessage: userId === "bad" ? "boom" : null,
        });
      },
    },
    preloadStrategyConfigs: async () =>
      new Map([["x.chat", { strategyConfig: {}, layoutConfig: {} }]]),
    userExists: async ({ userId }) => userId !== "ghost",
    onInApp: () => {},
    baseUrl: () => "https://cs.example.com",
  });
  return { notifyUsers, rows, sent };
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
    const { notifyUsers, rows, sent } = setup();
    const out = await notifyUsers({
      ...base,
      userIds: ["a", "bad"],
      importance: "info",
      callFlowId: "flow",
    });
    expect(rows.every((r) => r.importance === "critical")).toBe(true);
    expect(sent.every((s) => s.notification.urgency === "page")).toBe(true);
    expect(sent[0]?.notification.callFlowId).toBe("flow");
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

  it("a retry with the same key delivers once", async () => {
    const { notifyUsers, sent } = setup();
    await notifyUsers({ ...base, userIds: ["a"] });
    const again = await notifyUsers({ ...base, userIds: ["a"] });
    expect(again.notified).toEqual([]);
    expect(sent).toHaveLength(1);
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
