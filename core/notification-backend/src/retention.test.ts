import { describe, expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { retentionSettings } from "@checkstack/notification-common";
import { retentionPurgeJob } from "./jobs";
import { runRetentionPurge } from "./retention";
import { purgeOldNotifications } from "./service";
import * as schema from "./schema";

interface Captured {
  text: string;
  params: unknown[];
}

/** Fake pg client: `expired` ids are handed out `limit` at a time. */
function fakeDb({ expired }: { expired: string[] }) {
  const queries: Captured[] = [];
  let remaining = [...expired];
  const client = {
    query: async (
      config: { text: string; values?: unknown[] },
      values?: unknown[],
    ) => {
      const params = values ?? config.values ?? [];
      const text = config.text.toLowerCase();
      queries.push({ text: config.text, params });
      if (text.startsWith("select")) {
        const limit = Number(params.at(-1));
        const rows = remaining.slice(0, limit).map((id) => [id]);
        return { rows, fields: [], rowCount: rows.length };
      }
      if (text.startsWith("delete")) {
        const deleted = new Set(params as string[]);
        remaining = remaining.filter((id) => !deleted.has(id));
      }
      return { rows: [], fields: [], rowCount: 0 };
    },
  };
  return {
    db: drizzle({ client: client as never, schema }) as never,
    queries,
  };
}

const settingsOf = (value: { enabled: boolean; retentionDays: number }) => ({
  get: (async () => value) as never,
});
const logger = { info: () => {} };

describe("notification retention purge", () => {
  it("is a daily job with its own persisted ids", () => {
    expect(retentionPurgeJob.cron).toBe("41 3 * * *");
    expect(retentionPurgeJob.names.queue).toBe("notification-retention-purge");
  });

  it("enabled: deletes only rows older than the cutoff, in batches", async () => {
    const { db, queries } = fakeDb({ expired: ["a", "b", "c"] });
    const now = new Date("2026-03-31T00:00:00Z");
    const purged = await runRetentionPurge({
      db,
      settings: settingsOf({ enabled: true, retentionDays: 30 }),
      logger,
      now,
    });
    expect(purged).toBe(3);
    const select = queries.find((q) =>
      q.text.toLowerCase().startsWith("select"),
    );
    expect(select?.text.toLowerCase()).toContain('"created_at" <');
    expect(select?.text.toLowerCase()).toContain("limit");
    const cutoff = select?.params.find(
      (p) => typeof p === "string" && p.includes("2026-03-01"),
    );
    expect(cutoff).toBeDefined();
    expect(
      queries.some((q) => q.text.toLowerCase().startsWith("delete")),
    ).toBe(true);
  });

  it("disabled: runs no query at all", async () => {
    const { db, queries } = fakeDb({ expired: ["a"] });
    const purged = await runRetentionPurge({
      db,
      settings: settingsOf({ enabled: false, retentionDays: 30 }),
      logger,
    });
    expect(purged).toBe(0);
    expect(queries).toHaveLength(0);
  });

  it("reads the notification retention settings definition", async () => {
    let asked: unknown;
    const { db } = fakeDb({ expired: [] });
    await runRetentionPurge({
      db,
      settings: {
        get: (async (def: unknown) => {
          asked = def;
          return { enabled: false, retentionDays: 30 };
        }) as never,
      },
      logger,
    });
    expect(asked).toBe(retentionSettings);
  });

  it("deletes a backlog in bounded batches", async () => {
    const { db, queries } = fakeDb({ expired: ["a", "b", "c", "d", "e"] });
    const purged = await purgeOldNotifications({
      db,
      enabled: true,
      retentionDays: 1,
      batchSize: 2,
    });
    expect(purged).toBe(5);
    const deletes = queries.filter((q) =>
      q.text.toLowerCase().startsWith("delete"),
    );
    expect(deletes).toHaveLength(3);
  });
});
