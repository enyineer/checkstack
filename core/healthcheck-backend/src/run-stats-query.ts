import { and, eq, gte, inArray, isNull, lt, lte, sql, type SQL } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { HealthCheckStatus } from "@checkstack/healthcheck-common";
import {
  DEFAULT_RETENTION_CONFIG,
  healthCheckAggregates,
  healthCheckRuns,
  systemHealthChecks,
} from "./schema";
import * as schema from "./schema";
import {
  runStatsBuckets,
  summarizeRunStats,
  type RunStats,
  type RunStatsPart,
} from "./run-stats.logic";

const HOUR_MS = 3_600_000;

/** The two tables runs are counted from; both have these columns. */
export type RunStatsTable = typeof healthCheckRuns | typeof healthCheckAggregates;

export interface RunStatsFilter {
  systemIds?: string[];
  configurationId?: string;
  /** "local" = the server's own runs, a satellite id = that satellite's. */
  sourceFilter?: string;
  statusFilter?: HealthCheckStatus[];
  /** `null` = the runs without an environment; omitted = every run. */
  environmentId?: string | null;
  environmentIds?: string[];
  /** The caller's visibility, as SQL over either table. */
  scope?: (table: RunStatsTable) => SQL | undefined;
}

function filterConditions({
  table,
  filter,
}: {
  table: RunStatsTable;
  filter: RunStatsFilter;
}): (SQL | undefined)[] {
  const { systemIds, configurationId, sourceFilter, environmentId, environmentIds } = filter;
  return [
    systemIds && inArray(table.systemId, systemIds),
    configurationId ? eq(table.configurationId, configurationId) : undefined,
    sourceFilter === "local"
      ? isNull(table.sourceId)
      : sourceFilter
        ? eq(table.sourceId, sourceFilter)
        : undefined,
    environmentId === null
      ? isNull(table.environmentId)
      : environmentId === undefined
        ? undefined
        : eq(table.environmentId, environmentId),
    environmentIds && environmentIds.length > 0
      ? inArray(table.environmentId, environmentIds)
      : undefined,
    filter.scope?.(table),
  ];
}

/**
 * Run statistics over a window, one report per group, counted in the database.
 *
 * Raw runs live for days only, so older time is counted from the hourly and
 * daily summaries, which hold every run since it was made. The newest runs are
 * always counted one by one. How far back that goes depends on what is asked:
 *  - Buckets of an hour or more: one day. Raw runs are never kept shorter, and
 *    whole hours fit such buckets.
 *  - Finer buckets, or a status filter (a summary holds no latency per status):
 *    as far back as the assignment keeps its raw runs.
 */
export async function readRunStats({
  db,
  filter,
  groupBy,
  startDate,
  endDate,
  maxBuckets,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  filter: RunStatsFilter;
  /** One report per system or per check; omitted, one under the key "". */
  groupBy?: "systemId" | "configurationId";
  startDate: Date;
  endDate: Date;
  maxBuckets: number;
  now?: Date;
}): Promise<Record<string, RunStats>> {
  const { count, intervalMs } = runStatsBuckets({ startDate, endDate, maxBuckets });
  const statuses = filter.statusFilter?.length ? filter.statusFilter : undefined;
  const perRun = intervalMs < HOUR_MS || statuses !== undefined;

  // Dates in raw SQL go through the column's type, never the session's zone.
  const at = (date: Date) => sql`${sql.param(date, healthCheckRuns.timestamp)}::timestamp`;
  const nextHour = (date: Date) => new Date((Math.floor(date.getTime() / HOUR_MS) + 1) * HOUR_MS);
  const keptDays = (key: "rawRetentionDays" | "hourlyRetentionDays") =>
    sql`coalesce((${systemHealthChecks.retentionConfig}->>${sql.raw(`'${key}'`)})::int, ${DEFAULT_RETENTION_CONFIG[key]}::int)`;
  // Hours folded into a day cannot be left out again, so never past them.
  const rawDays = sql`least(${keptDays("rawRetentionDays")}, ${keptDays("hourlyRetentionDays")})`;
  /** From here on runs are counted one by one, before it from the summaries. */
  const rawSince = perRun
    ? sql`(${at(nextHour(now))} - make_interval(days => ${rawDays}))`
    : at(nextHour(new Date(now.getTime() - 24 * HOUR_MS)));

  const bucketOf = (moment: SQL) =>
    sql<number>`least(${count - 1}::int, floor(extract(epoch from (${moment} - ${at(startDate)})) * 1000 / ${intervalMs}::float8)::int)`;
  const keyOf = (table: RunStatsTable) =>
    groupBy ? sql<string>`${table[groupBy]}::text` : sql<string>`''::text`;
  const assignmentOf = (table: RunStatsTable) =>
    and(
      eq(systemHealthChecks.systemId, table.systemId),
      eq(systemHealthChecks.configurationId, table.configurationId),
    );
  // The whole window is a group of its own, so its percentile is exact.
  const grouping = sql`grouping sets ((1, 2), (1))`;
  const number = (value: SQL) => sql<number>`(${value})::float8`;

  const runs = healthCheckRuns;
  const rawBucket = bucketOf(sql`${runs.timestamp}`);
  const rawQuery = db
    .select({
      key: keyOf(runs),
      bucket: rawBucket,
      runCount: number(sql`count(*)`),
      healthy: number(sql`count(*) filter (where ${runs.status} = 'healthy')`),
      degraded: number(sql`count(*) filter (where ${runs.status} = 'degraded')`),
      unhealthy: number(sql`count(*) filter (where ${runs.status} = 'unhealthy')`),
      latencySumMs: number(sql`coalesce(sum(${runs.latencyMs}), 0)`),
      latencyCount: number(sql`count(${runs.latencyMs})`),
      minLatencyMs: sql<number | null>`min(${runs.latencyMs})`,
      maxLatencyMs: sql<number | null>`max(${runs.latencyMs})`,
      p95LatencyMs: sql<
        number | null
      >`percentile_disc(0.95) within group (order by ${runs.latencyMs})`,
      firstRunAt: sql<Date>`min(${runs.timestamp})`.mapWith(runs.timestamp),
    })
    .from(runs)
    .leftJoin(systemHealthChecks, assignmentOf(runs))
    .where(
      and(
        ...filterConditions({ table: runs, filter }),
        statuses && inArray(runs.status, statuses),
        gte(runs.timestamp, startDate),
        lte(runs.timestamp, endDate),
        // The summary of a partly covered first hour starts before the window
        // and is left out below, so that hour's runs are counted here.
        sql`(${runs.timestamp} >= ${rawSince} or ${runs.timestamp} < ${at(nextHour(new Date(startDate.getTime() - 1)))})`,
      ),
    )
    .groupBy(grouping);

  const summaries = healthCheckAggregates;
  const countOf = {
    healthy: summaries.healthyCount,
    degraded: summaries.degradedCount,
    unhealthy: summaries.unhealthyCount,
  };
  const counted = (status: HealthCheckStatus) =>
    statuses && !statuses.includes(status)
      ? sql`0::float8`
      : number(sql`sum(${countOf[status]})`);
  const countedRuns = statuses
    ? number(sql.join(statuses.map((status) => sql`sum(${countOf[status]})`), sql` + `))
    : number(sql`sum(${summaries.runCount})`);
  // The latency of a summary is that of all its runs, whatever their status.
  const latency = (value: SQL) => (statuses ? sql<null>`null` : value);
  const latencySum = sql`coalesce(${summaries.latencySumMs}, ${summaries.avgLatencyMs} * ${summaries.runCount})`;
  const summaryQuery = db
    .select({
      key: keyOf(summaries),
      bucket: bucketOf(sql`${summaries.bucketStart}`),
      runCount: sql<number>`${countedRuns}`,
      healthy: sql<number>`${counted("healthy")}`,
      degraded: sql<number>`${counted("degraded")}`,
      unhealthy: sql<number>`${counted("unhealthy")}`,
      latencySumMs: number(sql`coalesce(${latency(sql`sum(${latencySum}::float8)`)}, 0)`),
      latencyCount: number(
        sql`coalesce(${latency(sql`sum(${summaries.runCount}) filter (where ${latencySum} is not null)`)}, 0)`,
      ),
      minLatencyMs: sql<number | null>`${latency(sql`min(${summaries.minLatencyMs})`)}`,
      maxLatencyMs: sql<number | null>`${latency(sql`max(${summaries.maxLatencyMs})`)}`,
      p95LatencyMs: sql<number | null>`${latency(sql`max(${summaries.p95LatencyMs})`)}`,
      firstRunAt: sql<Date>`min(${summaries.bucketStart})`.mapWith(summaries.bucketStart),
    })
    .from(summaries)
    .leftJoin(systemHealthChecks, assignmentOf(summaries))
    .where(
      and(
        ...filterConditions({ table: summaries, filter }),
        gte(summaries.bucketStart, startDate),
        lt(summaries.bucketStart, endDate),
        sql`${summaries.bucketStart} < ${rawSince}`,
      ),
    )
    .groupBy(grouping);

  const [rawRows, summaryRows] = await Promise.all([rawQuery, summaryQuery]);
  const byKey = new Map<string, RunStatsPart[]>();
  for (const { key, ...part } of [...rawRows, ...summaryRows]) {
    // A status filter can leave a summary without a run to count.
    if (part.runCount === 0) continue;
    const parts = byKey.get(key);
    if (parts) parts.push(part);
    else byKey.set(key, [part]);
  }
  return Object.fromEntries(
    [...byKey].map(([key, parts]) => [
      key,
      summarizeRunStats({ parts, startDate, endDate, maxBuckets }),
    ]),
  );
}
