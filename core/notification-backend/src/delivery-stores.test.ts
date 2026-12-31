import { describe, expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  createDigestStore,
  createScheduleStore,
  createThreadStore,
} from "./delivery-stores";
import * as schema from "./schema";

interface Captured {
  text: string;
  params: unknown[];
}

function fake(rowsFor: (text: string) => unknown[][] = () => []) {
  const queries: Captured[] = [];
  const client = {
    query: async (
      config: { text: string; values?: unknown[] },
      values?: unknown[],
    ) => {
      const text = config.text;
      queries.push({ text, params: values ?? config.values ?? [] });
      const rows = rowsFor(text);
      return { rows, fields: [], rowCount: rows.length };
    },
  };
  return { db: drizzle({ client: client as never, schema }) as never, queries };
}

describe("digest store SQL", () => {
  const now = new Date("2026-03-01T08:00:00Z");

  it("claimDue locks rows with FOR UPDATE SKIP LOCKED and writes the claim token in one statement", async () => {
    const { db, queries } = fake();
    await createDigestStore({ db }).claimDue({
      now,
      claimToken: "tok",
      limit: 100,
      leaseMs: 300_000,
    });
    expect(queries).toHaveLength(1);
    const sql = queries[0]!.text.toLowerCase();
    expect(sql).toContain("update");
    expect(sql).toContain("for update skip locked");
    expect(sql).toContain('"delivered_at" is null');
    expect(sql).toContain('"release_at" <=');
    expect(sql).toContain('"claimed_at" is null or');
    expect(sql).toContain("returning");
    expect(queries[0]!.params).toContain("tok");
  });

  it("finish only settles rows still carrying the caller's claim token", async () => {
    const { db, queries } = fake();
    await createDigestStore({ db }).finish({ ids: ["a"], claimToken: "tok", now });
    const sql = queries[0]!.text.toLowerCase();
    expect(sql).toContain('"claim_token" =');
    expect(sql).toContain('"delivered_at" is null');
  });

  it("finish and releaseForRetry with no ids issue no query", async () => {
    const { db, queries } = fake();
    const store = createDigestStore({ db });
    expect(await store.finish({ ids: [], claimToken: "t", now })).toBe(0);
    await store.releaseForRetry({ ids: [], claimToken: "t", retryAt: now });
    expect(queries).toHaveLength(0);
  });

  it("releaseForRetry clears the claim, reschedules and counts the attempt", async () => {
    const { db, queries } = fake();
    await createDigestStore({ db }).releaseForRetry({
      ids: ["a"],
      claimToken: "tok",
      retryAt: now,
    });
    const sql = queries[0]!.text.toLowerCase();
    expect(sql).toContain('"claimed_at" = $');
    expect(sql).toContain('"attempts" = "notification_digest_items"."attempts" + 1');
    // claimed_at and claim_token are cleared (bound null).
    expect(queries[0]!.params.filter((p) => p === null)).toHaveLength(2);
    expect(sql).toContain('"claim_token" =');
  });

  it("releaseNow targets only the user's undelivered items", async () => {
    const { db, queries } = fake();
    await createDigestStore({ db }).releaseNow({ userId: "u1", now });
    const sql = queries[0]!.text.toLowerCase();
    expect(sql).toContain('"user_id" =');
    expect(sql).toContain('"delivered_at" is null');
  });
});

describe("schedule store", () => {
  it("loads settings and channel prefs for ALL recipients in two set-based queries", async () => {
    const { db, queries } = fake();
    const result = await createScheduleStore({ db }).loadForUsers({
      userIds: ["u1", "u2", "u3"],
    });
    expect(queries).toHaveLength(2);
    expect(queries.every((q) => q.text.toLowerCase().includes(" in ("))).toBe(true);
    // Users without rows get the defaults.
    expect(result.get("u2")?.quiet.quietHoursEnabled).toBe(false);
    expect(result.get("u2")?.channels.size).toBe(0);
  });

  it("issues no query for an empty recipient list", async () => {
    const { db, queries } = fake();
    await createScheduleStore({ db }).loadForUsers({ userIds: [] });
    expect(queries).toHaveLength(0);
  });

  it("reads a saved time zone, and nothing when none was saved", async () => {
    const { db, queries } = fake();
    expect(
      await createScheduleStore({ db }).savedTimeZone({ userId: "u1" }),
    ).toBeUndefined();
    expect(queries).toHaveLength(1);
  });

  it("upserts quiet hours keyed on the user", async () => {
    const { db, queries } = fake();
    await createScheduleStore({ db }).setQuietHours({
      userId: "u1",
      quiet: {
        timeZone: "Europe/Berlin",
        quietHoursEnabled: true,
        quietStart: "22:00",
        quietEnd: "07:00",
        criticalBypass: true,
      },
    });
    expect(queries[0]!.text.toLowerCase()).toContain("on conflict");
  });
});

describe("thread store", () => {
  it("loads every recipient's root of one thread in one query", async () => {
    const { db, queries } = fake((text) =>
      text.toLowerCase().includes("select")
        ? [["incident.1", "notification-slack.slack", "u1", "123.45", { channelId: "C1" }, new Date(), new Date()]]
        : [],
    );
    const roots = await createThreadStore({ db }).loadRoots({
      threadKey: "incident.1",
      userIds: ["u1", "u2"],
    });
    expect(queries).toHaveLength(1);
    expect(roots.get("u1")?.get("notification-slack.slack")).toEqual({
      externalId: "123.45",
      meta: { channelId: "C1" },
    });
  });

  it("saveRoot upserts on (thread, channel, user)", async () => {
    const { db, queries } = fake();
    await createThreadStore({ db }).saveRoot({
      threadKey: "incident.1",
      strategyQualifiedId: "notification-slack.slack",
      userId: "u1",
      root: { externalId: "9" },
    });
    expect(queries[0]!.text.toLowerCase()).toContain("on conflict");
  });
});
