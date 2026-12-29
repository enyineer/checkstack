import { and, eq, gte, inArray, isNull, lt, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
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
  type RunStatsPercentiles,
  type RunStats,
  type RunStatsPart,
} from "./run-stats.logic";

const HOUR_MS = 3_600_000;

const PercentileRowSchema = z.object({
  key: z.string(),
  bucket: z.number().nullable(),
  p95: z.number().nullable(),
});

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
 *
 * The 95th percentile is read apart (percentiles cannot be added up): from the
 * latency of every run that is still stored, and before that from the latency
 * distribution (t-digest) that each hourly summary carries. A daily summary has
 * none, so what reaches into one has no percentile.
 */
export async function readRunStats({
  db,
  filter,
  groupBy,
  startDate,
  endDate,
  maxBuckets,
  percentiles = true,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  filter: RunStatsFilter;
  /** One report per system or per check; omitted, one under the key "". */
  groupBy?: "systemId" | "configurationId";
  startDate: Date;
  endDate: Date;
  maxBuckets: number;
  /** `false` skips what reads every latency: the percentile and an exact average. */
  percentiles?: boolean | undefined;
  now?: Date;
}): Promise<Record<string, RunStats>> {
  const { count, intervalMs } = runStatsBuckets({ startDate, endDate, maxBuckets });
  const statuses = filter.statusFilter?.length ? filter.statusFilter : undefined;
  const countPerRun = intervalMs < HOUR_MS || statuses !== undefined;

  // Dates in raw SQL go through the column's type, never the session's zone.
  const at = (date: Date) => sql`${sql.param(date, healthCheckRuns.timestamp)}::timestamp`;
  const nextHour = (date: Date) => new Date((Math.floor(date.getTime() / HOUR_MS) + 1) * HOUR_MS);
  const keptDays = (key: "rawRetentionDays" | "hourlyRetentionDays") =>
    sql`coalesce((${systemHealthChecks.retentionConfig}->>${sql.raw(`'${key}'`)})::int, ${DEFAULT_RETENTION_CONFIG[key]}::int)`;
  // Hours folded into a day cannot be left out again, so never past them.
  const rawDays = sql`least(${keptDays("rawRetentionDays")}, ${keptDays("hourlyRetentionDays")})`;
  /** From this hour on, every raw run is still stored. */
  const rawKeptSince = sql`(${at(nextHour(now))} - make_interval(days => ${rawDays}))`;
  /** From here on runs are counted one by one, before it from the summaries. */
  const rawSince = countPerRun
    ? rawKeptSince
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
  // Every bucket, and the whole window.
  const grouping = sql`grouping sets ((1, 2), (1))`;
  const number = (value: SQL) => sql<number>`(${value})::float8`;

  const runs = healthCheckRuns;
  const summaries = healthCheckAggregates;
  const rawWindow = (since: SQL) =>
    and(
      ...filterConditions({ table: runs, filter }),
      statuses && inArray(runs.status, statuses),
      gte(runs.timestamp, startDate),
      lte(runs.timestamp, endDate),
      // The summary of a partly covered first hour starts before the window
      // and is left out below, so that hour's runs are counted here.
      sql`(${runs.timestamp} >= ${since} or ${runs.timestamp} < ${at(nextHour(new Date(startDate.getTime() - 1)))})`,
    );
  const summaryWindow = (until: SQL) =>
    and(
      ...filterConditions({ table: summaries, filter }),
      gte(summaries.bucketStart, startDate),
      lt(summaries.bucketStart, endDate),
      sql`${summaries.bucketStart} < ${until}`,
    );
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
      firstRunAt: sql<Date>`min(${runs.timestamp})`.mapWith(runs.timestamp),
    })
    .from(runs)
    .leftJoin(systemHealthChecks, assignmentOf(runs))
    .where(rawWindow(rawSince))
    .groupBy(grouping);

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
  // The distribution counts only the runs that have a latency. Unpacking it is
  // slow for many systems, so it is left out together with the percentile.
  // Without it (also in a daily summary) all runs are counted, so those without
  // a latency lower the average a little.
  const latencyRuns = percentiles
    ? sql`
      coalesce((
        select sum(entry::float8)
        from jsonb_array_elements_text(${summaries.tdigestState}) with ordinality as pair(entry, position)
        where position % 2 = 0
      ), ${summaries.runCount})
    `
    : sql`${summaries.runCount}`;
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
        sql`coalesce(${latency(sql`sum(${latencyRuns}) filter (where ${latencySum} is not null)`)}, 0)`,
      ),
      minLatencyMs: sql<number | null>`${latency(sql`min(${summaries.minLatencyMs})`)}`,
      maxLatencyMs: sql<number | null>`${latency(sql`max(${summaries.maxLatencyMs})`)}`,
      firstRunAt: sql<Date>`min(${summaries.bucketStart})`.mapWith(summaries.bucketStart),
    })
    .from(summaries)
    .leftJoin(systemHealthChecks, assignmentOf(summaries))
    .where(summaryWindow(rawSince))
    .groupBy(grouping);

  // How many runs had which latency: one row per value and bucket. A summary
  // without a distribution gives a row without a value.
  const storedLatencies = sql`
    select ${keyOf(runs)} as key, ${rawBucket} as bucket, ${runs.latencyMs}::float8 as value, 1::float8 as n
    from ${runs} left join ${systemHealthChecks} on ${assignmentOf(runs)}
    where ${rawWindow(rawKeptSince)} and ${runs.latencyMs} is not null
  `;
  const summarizedLatencies = sql`
    select ${keyOf(summaries)}, ${bucketOf(sql`${summaries.bucketStart}`)}, centroid.mean, coalesce(centroid.n, 0)
    from ${summaries} left join ${systemHealthChecks} on ${assignmentOf(summaries)}
    left join lateral (
      select max(entry::float8) filter (where position % 2 = 1) as mean,
             max(entry::float8) filter (where position % 2 = 0) as n
      from jsonb_array_elements_text(${summaries.tdigestState}) with ordinality as pair(entry, position)
      group by (position - 1) / 2
    ) as centroid on true
    where ${summaryWindow(rawKeptSince)} and ${summaries.avgLatencyMs} is not null
  `;
  const reached = (scope: SQL) => sql`
    sum(n) over (partition by ${scope} order by value) >= ceil(0.95 * sum(n) over (partition by ${scope}) - 1e-9)
  `;
  const p95 = (isReached: SQL) =>
    sql`case when bool_or(value is null) then null else round(min(value) filter (where ${isReached})) end::float8`;
  const percentileQuery = sql`
    with latencies as materialized (
      select key, bucket, value, sum(n) as n
      from (${statuses ? storedLatencies : sql`${storedLatencies} union all ${summarizedLatencies}`}) as latency
      group by key, bucket, value
    ), ranked as (
      select key, bucket, value, ${reached(sql`key, bucket`)} as in_bucket, ${reached(sql`key`)} as in_window
      from latencies
    )
    select key, bucket, ${p95(sql`in_bucket`)} as p95 from ranked group by key, bucket
    union all
    select key, null, ${p95(sql`in_window`)} from ranked group by key
  `;

  const [rawRows, summaryRows, percentileRows] = await Promise.all([
    rawQuery,
    summaryQuery,
    percentiles ? db.execute(percentileQuery).then(({ rows }) => rows) : [],
  ]);
  const p95ByKey = new Map<string, RunStatsPercentiles>();
  for (const row of percentileRows) {
    const { key, bucket, p95: value } = PercentileRowSchema.parse(row);
    if (value === null) continue;
    const known = p95ByKey.get(key) ?? new Map<number | null, number>();
    p95ByKey.set(key, known.set(bucket, value));
  }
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
      summarizeRunStats({
        parts,
        percentiles: p95ByKey.get(key),
        startDate,
        endDate,
        maxBuckets,
      }),
    ]),
  );
}
