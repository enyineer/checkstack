import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import {
  HeldNotificationPayloadSchema,
  type HeldNotificationPayload,
} from "./held-payload";

// Key coverage: zod strips keys a schema does not declare, so a payload field
// the schema misses would silently vanish from held digest items. These fail
// to compile (`true` is not assignable to `false`) when a key is missing.
type Missing<A, B> = Exclude<keyof A, keyof B>;
type Covers<A, B> = [Missing<A, B>] extends [never] ? true : false;
type Element<T> = T extends ReadonlyArray<infer E> ? E : never;

const topLevel: Covers<NotificationPayload, HeldNotificationPayload> = true;
const subjects: Covers<
  Element<NonNullable<NotificationPayload["subjects"]>>,
  Element<NonNullable<HeldNotificationPayload["subjects"]>>
> = true;
const fields: Covers<
  Element<NonNullable<NotificationPayload["fields"]>>,
  Element<NonNullable<HeldNotificationPayload["fields"]>>
> = true;
const thread: Covers<
  NonNullable<NotificationPayload["thread"]>,
  NonNullable<HeldNotificationPayload["thread"]>
> = true;
const interactive: Covers<
  NonNullable<NotificationPayload["interactive"]>,
  NonNullable<HeldNotificationPayload["interactive"]>
> = true;

describe("HeldNotificationPayloadSchema", () => {
  it("covers every NotificationPayload key (compile-time)", () => {
    expect([topLevel, subjects, fields, thread, interactive]).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    // @ts-expect-error a schema missing a payload key fails the coverage check.
    const broken: Covers<NotificationPayload, { title: string }> = true;
    expect(Boolean(broken)).toBe(true);
  });

  it("round-trips a full payload unchanged", () => {
    const payload: NotificationPayload = {
      title: "Disk full",
      body: "**/var** is at 99%",
      importance: "critical",
      action: { label: "Open", url: "https://example.test/x" },
      subjects: [
        { kind: "catalog.system", id: "s1", name: "DB", status: "unhealthy" },
      ],
      fields: [{ name: "Usage", value: "99%", inline: true }],
      source: "Health checks",
      timestamp: "2026-03-02T03:00:00.000Z",
      imageUrl: "https://example.test/chart.png",
      type: "healthcheck.alert",
      thread: { event: "update", root: { externalId: "ts-1", meta: { channel: "C1" } } },
      interactive: { acknowledge: { actionId: "a1", label: "Ack" } },
    };
    expect(HeldNotificationPayloadSchema.parse(payload)).toEqual(payload);
  });

  it("rejects a row without the required fields", () => {
    expect(
      HeldNotificationPayloadSchema.safeParse({ body: "orphan" }).success,
    ).toBe(false);
  });
});
