/**
 * Run-retention job wiring and settings. What the purge deletes is covered
 * against a real Postgres in `retention.it.test.ts`.
 */
import { describe, expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  DEFAULT_RUN_RETENTION_DAYS,
  runRetentionSettings,
} from "@checkstack/automation-common";
import { runRetentionJob } from "./jobs";
import { FINISHED_RUN_STATUSES, runRunRetention } from "./retention";
import * as schema from "./schema";

/** Fake pg client recording every statement; selects return no rows. */
function fakeDb() {
  const queries: Array<{ text: string; params: unknown[] }> = [];
  const client = {
    query: async (
      config: { text: string; values?: unknown[] },
      values?: unknown[],
    ) => {
      queries.push({ text: config.text, params: values ?? config.values ?? [] });
      return { rows: [], fields: [], rowCount: 0 };
    },
  };
  return { db: drizzle({ client: client as never, schema }) as never, queries };
}

const settingsOf = (value: { enabled: boolean; retentionDays: number }) => ({
  get: (async () => value) as never,
});
const logger = { info: () => {} };

describe("automation run retention", () => {
  it("is a daily job", () => {
    expect(runRetentionJob.id).toBe("run-retention");
    expect(runRetentionJob.cron).toBe("23 4 * * *");
  });

  it("defaults to on, keeping finished runs for 90 days", () => {
    expect(runRetentionSettings.default).toEqual({
      enabled: true,
      retentionDays: DEFAULT_RUN_RETENTION_DAYS,
    });
    expect(DEFAULT_RUN_RETENTION_DAYS).toBe(90);
  });

  it("only ever deletes runs in a finished status", () => {
    expect([...FINISHED_RUN_STATUSES].toSorted()).toEqual([
      "cancelled",
      "failed",
      "skipped",
      "success",
    ]);
  });

  it("disabled: touches nothing", async () => {
    const { db, queries } = fakeDb();
    const purged = await runRunRetention({
      db,
      settings: settingsOf({ enabled: false, retentionDays: 90 }),
      logger,
    });
    expect(purged).toBe(0);
    expect(queries).toEqual([]);
  });

  it("enabled: selects finished runs older than the cutoff", async () => {
    const { db, queries } = fakeDb();
    const now = new Date("2026-06-01T00:00:00Z");
    await runRunRetention({
      db,
      settings: settingsOf({ enabled: true, retentionDays: 30 }),
      logger,
      now,
    });
    expect(queries).toHaveLength(1);
    const [select] = queries;
    expect(select?.text.toLowerCase()).toStartWith("select");
    expect(select?.params).toContain("success");
    expect(select?.params).not.toContain("waiting");
    const cutoff = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    expect(
      select?.params.some(
        (param) => typeof param === "string" && param.startsWith(cutoff.slice(0, 10)),
      ),
    ).toBe(true);
  });
});
