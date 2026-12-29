import type { D1Like } from "./d1";
import {
  statsToDailyRows,
  type Stats,
} from "./aggregate";
import type { StoredReport } from "./stored-reports";
import type { VersionedReport } from "./validate";

const DAY_MS = 24 * 60 * 60 * 1000;
export const REPORT_RETENTION_DAYS = 90;

/** The most reports, and the most payload characters, held in memory at once. */
const REPORT_PAGE = { rows: 500, characters: 8 * 1024 * 1024 };

/**
 * Count one accepted report for the installation today, atomically. Returns
 * false (nothing counted) when the daily limit is already used up.
 */
export async function takeRateSlot({
  db,
  installationId,
  day,
  limit,
}: {
  db: D1Like;
  installationId: string;
  day: string;
  limit: number;
}): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (installation_id, day, count) VALUES (?, ?, 1)
       ON CONFLICT (installation_id, day) DO UPDATE SET count = count + 1
       WHERE count < ?
       RETURNING count`,
    )
    .bind(installationId, day, limit)
    .first<{ count: number }>();
  return row !== null;
}

/**
 * Give back a slot taken by `takeRateSlot` when the report it was taken for
 * could not be stored, so a transient failure never costs the installation
 * one of its daily reports.
 */
export async function refundRateSlot({
  db,
  installationId,
  day,
}: {
  db: D1Like;
  installationId: string;
  day: string;
}): Promise<void> {
  await db
    .prepare(
      `UPDATE rate_limits SET count = count - 1
       WHERE installation_id = ? AND day = ? AND count > 0`,
    )
    .bind(installationId, day)
    .run();
}

export async function upsertReport({
  db,
  report,
  periodStart,
  receivedAt,
}: {
  db: D1Like;
  report: VersionedReport;
  periodStart: string;
  receivedAt: string;
}): Promise<void> {
  await db
    .prepare(
      `INSERT INTO reports
         (installation_id, period_start, received_at, schema_version, level, version, deployment, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (installation_id, period_start) DO UPDATE SET
         received_at = excluded.received_at,
         schema_version = excluded.schema_version,
         level = excluded.level,
         version = excluded.version,
         deployment = excluded.deployment,
         payload = excluded.payload`,
    )
    .bind(
      report.installationId,
      periodStart,
      receivedAt,
      report.schemaVersion,
      report.level,
      report.basic.version,
      report.basic.deployment,
      JSON.stringify(report),
    )
    .run();
}

/** Whether a report of the installation is stored. */
export async function isKnownInstallation({
  db,
  installationId,
}: {
  db: D1Like;
  installationId: string;
}): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 AS known FROM reports WHERE installation_id = ? LIMIT 1`)
    .bind(installationId)
    .first<{ known: number }>();
  return row !== null;
}

/**
 * Reports whose period starts in `[since, until)`, sorted by installation and
 * period. Read page by page: the whole window can be larger than the memory of
 * a Worker.
 */
export async function* readReportsInWindow({
  db,
  since,
  until,
  page = REPORT_PAGE,
}: {
  db: D1Like;
  since: string;
  until: string;
  page?: { rows: number; characters: number };
}): AsyncGenerator<StoredReport> {
  let after = { installationId: "", periodStart: "" };
  for (;;) {
    // The `+` keeps SQLite on the primary key, which has the order already. A
    // page has at least one report, however large that is.
    const { results } = await db
      .prepare(
        `SELECT installationId, periodStart, payload FROM (
           SELECT installationId, periodStart, payload,
             SUM(length(payload)) OVER (ORDER BY installationId, periodStart ROWS UNBOUNDED PRECEDING) AS characters,
             ROW_NUMBER() OVER (ORDER BY installationId, periodStart) AS position
           FROM (
             SELECT installation_id AS installationId, period_start AS periodStart, payload
             FROM reports
             WHERE (installation_id, period_start) > (?, ?)
               AND +period_start >= ? AND +period_start < ?
             ORDER BY installation_id, period_start LIMIT ?
           )
         ) WHERE characters <= ? OR position = 1
         ORDER BY installationId, periodStart`,
      )
      .bind(
        after.installationId,
        after.periodStart,
        since,
        until,
        page.rows,
        page.characters,
      )
      .all<StoredReport>();
    yield* results;
    const last = results.at(-1);
    if (!last) return;
    after = last;
  }
}

/** Replace the `daily_stats` rows of one day. */
export async function saveDailyStats({
  db,
  day,
  stats,
}: {
  db: D1Like;
  day: string;
  stats: Stats;
}): Promise<void> {
  const insert = `INSERT INTO daily_stats (day, metric, key, value) VALUES (?, ?, ?, ?)`;
  await db.batch([
    db.prepare(`DELETE FROM daily_stats WHERE day = ?`).bind(day),
    ...statsToDailyRows({ day, stats }).map((row) =>
      db.prepare(insert).bind(row.day, row.metric, row.key, row.value),
    ),
  ]);
}

export interface DailyPoint {
  day: string;
  value: number;
}

/** One `daily_stats` series from `since` (YYYY-MM-DD) on, oldest first. */
export async function loadDailySeries({
  db,
  metric,
  key,
  since,
}: {
  db: D1Like;
  metric: string;
  key: string;
  since: string;
}): Promise<DailyPoint[]> {
  const { results } = await db
    .prepare(
      `SELECT day, value FROM daily_stats
       WHERE metric = ? AND key = ? AND day >= ? ORDER BY day`,
    )
    .bind(metric, key, since)
    .all<DailyPoint>();
  return results;
}

/** Retention: raw reports older than 90 days and stale rate-limit rows. */
export async function pruneOld({
  db,
  now,
}: {
  db: D1Like;
  now: Date;
}): Promise<void> {
  const reportCutoff = new Date(
    now.getTime() - REPORT_RETENTION_DAYS * DAY_MS,
  ).toISOString();
  const rateCutoff = new Date(now.getTime() - 2 * DAY_MS)
    .toISOString()
    .slice(0, 10);
  await db.batch([
    db.prepare(`DELETE FROM reports WHERE received_at < ?`).bind(reportCutoff),
    db.prepare(`DELETE FROM rate_limits WHERE day < ?`).bind(rateCutoff),
  ]);
}
