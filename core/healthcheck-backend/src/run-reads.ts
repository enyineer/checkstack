/**
 * The set-based reads of the run history the status paths need.
 *
 * `health_check_runs` holds millions of rows, so nothing here may walk a
 * check's history. Postgres has no skip scan, so "which slices exist" is a
 * recursive query that jumps from one slice to the next on
 * `health_check_runs_slice_idx`, and every "newest run" is a `LIMIT` lookup per
 * slice in a `LATERAL` join. A read costs what its RESULT costs, not what the
 * history costs. `run-reads.it.test.ts` pins both the results and the plans.
 *
 * A slice is one (environment, source) pair; `null` environment = ran without
 * one, `null` source = the core. The index is on `coalesce(..., '')` so that a
 * `null` sorts and compares like any other value (ids are never empty).
 */
import { and, sql, type SQL } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { z } from "zod";
import { healthCheckRuns } from "./schema";
import * as schema from "./schema";

type Db = Pick<SafeDatabase<typeof schema>, "execute">;

export interface RunPair {
  systemId: string;
  configurationId: string;
}

export interface RunSliceRef extends RunPair {
  environmentId: string | null;
  sourceId: string | null;
}

export interface RunSlice extends RunSliceRef {
  newestAt: Date;
  /** Newest healthy run; only read with `withLastHealthy`. */
  lastHealthyAt: Date | null;
}

export interface WindowRun {
  id: string;
  status: schema.HealthCheckStatus;
  timestamp: Date;
  environmentId: string | null;
  sourceLabel: string | null;
}

/**
 * A raw query hands a zone-less timestamp over as a string; the column's mapper
 * reads it as UTC (the process time zone must not matter).
 */
export const timestampColumn = z
  .string()
  .transform((value) => z.date().parse(healthCheckRuns.timestamp.mapFromDriverValue(value)));

const pairRow = z.object({ system_id: z.string(), configuration_id: z.string() });

const sliceRow = pairRow.extend({
  environment_id: z.string().nullable(),
  source_id: z.string().nullable(),
  newest_at: timestampColumn,
  last_healthy_at: timestampColumn.nullable(),
});

const windowRow = z.object({
  window_index: z.coerce.number(),
  id: z.string(),
  status: z.enum(schema.healthCheckStatusEnum.enumValues),
  timestamp: timestampColumn,
  environment_id: z.string().nullable(),
  source_label: z.string().nullable(),
});

/** The runs of one slice, as `health_check_runs_slice_idx` is keyed. */
export function sliceCondition({
  environmentId,
  sourceId,
}: {
  environmentId: string | null;
  sourceId: string | null;
}): SQL {
  return and(
    sql`coalesce(${healthCheckRuns.environmentId}, '') = ${environmentId ?? ""}`,
    sql`coalesce(${healthCheckRuns.sourceId}, '') = ${sourceId ?? ""}`,
  )!;
}

/**
 * `with recursive ... slices(system_id, configuration_id, env, src)`: every
 * slice with a stored run of each wanted pair (`''` for null).
 */
export function slicesCte({ pairs }: { pairs: readonly RunPair[] }): SQL {
  return sql`
    with recursive wanted(system_id, configuration_id) as (
      select * from unnest(
        ${sql.param(pairs.map((pair) => pair.systemId))}::text[],
        ${sql.param(pairs.map((pair) => pair.configurationId))}::uuid[]
      )
    ), slices(system_id, configuration_id, env, src) as (
      select w.system_id, w.configuration_id, first.env, first.src
      from wanted w cross join lateral (
        select coalesce(r.environment_id, '') as env, coalesce(r.source_id, '') as src
        from ${healthCheckRuns} r
        where r.system_id = w.system_id and r.configuration_id = w.configuration_id
        order by coalesce(r.environment_id, ''), coalesce(r.source_id, '')
        limit 1
      ) first
      union all
      select s.system_id, s.configuration_id, next.env, next.src
      from slices s cross join lateral (
        select coalesce(r.environment_id, '') as env, coalesce(r.source_id, '') as src
        from ${healthCheckRuns} r
        where r.system_id = s.system_id and r.configuration_id = s.configuration_id
          and (coalesce(r.environment_id, ''), coalesce(r.source_id, '')) > (s.env, s.src)
        order by coalesce(r.environment_id, ''), coalesce(r.source_id, '')
        limit 1
      ) next
    )
  `;
}

/** The newest run of a slice of `slices s`, optionally only the healthy ones. */
function newestOfSlice({ healthyOnly }: { healthyOnly: boolean }): SQL {
  return sql`
    select r.timestamp as at from ${healthCheckRuns} r
    where r.system_id = s.system_id and r.configuration_id = s.configuration_id
      and coalesce(r.environment_id, '') = s.env and coalesce(r.source_id, '') = s.src
      ${healthyOnly ? sql`and r.status = 'healthy'` : sql``}
    order by r.timestamp desc
    limit 1
  `;
}

/** `null` sorts last, as the database sorts it. */
function compareNullable(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

/**
 * Every slice with a stored run of the pairs, ordered by environment, then
 * source, with its newest run (and newest healthy run).
 */
export async function readRunSlices({
  db,
  pairs,
  withLastHealthy = false,
}: {
  db: Db;
  pairs: readonly RunPair[];
  withLastHealthy?: boolean;
}): Promise<RunSlice[]> {
  if (pairs.length === 0) return [];
  const healthy = withLastHealthy
    ? sql`left join lateral (${newestOfSlice({ healthyOnly: true })}) newest_healthy on true`
    : sql``;
  const { rows } = await db.execute(sql`
    ${slicesCte({ pairs })}
    select s.system_id, s.configuration_id,
      nullif(s.env, '') as environment_id, nullif(s.src, '') as source_id,
      newest.at as newest_at,
      ${withLastHealthy ? sql`newest_healthy.at` : sql`null::timestamp`} as last_healthy_at
    from slices s
    cross join lateral (${newestOfSlice({ healthyOnly: false })}) newest
    ${healthy}
  `);
  return rows
    .map((row) => {
      const parsed = sliceRow.parse(row);
      return {
        systemId: parsed.system_id,
        configurationId: parsed.configuration_id,
        environmentId: parsed.environment_id,
        sourceId: parsed.source_id,
        newestAt: parsed.newest_at,
        lastHealthyAt: parsed.last_healthy_at,
      };
    })
    .toSorted(
      (a, b) =>
        compareNullable(a.environmentId, b.environmentId) ||
        compareNullable(a.sourceId, b.sourceId),
    );
}

async function readWindows({
  db,
  wanted,
  count,
}: {
  db: Db;
  /** A query `wanted(window_index, ...)` and the lateral reading its runs. */
  wanted: SQL;
  count: number;
}): Promise<WindowRun[][]> {
  const windows = Array.from({ length: count }, (): WindowRun[] => []);
  if (count === 0) return windows;
  const { rows } = await db.execute(wanted);
  for (const row of rows) {
    const parsed = windowRow.parse(row);
    windows[parsed.window_index]?.push({
      id: parsed.id,
      status: parsed.status,
      timestamp: parsed.timestamp,
      environmentId: parsed.environment_id,
      sourceLabel: parsed.source_label,
    });
  }
  // Newest first; the join does not promise to keep the order of a lateral.
  for (const window of windows) {
    window.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }
  return windows;
}

const runColumns = sql`r.id, r.status, r.timestamp, r.environment_id, r.source_label`;

/** The newest runs of each check (all its slices), newest first, one array per pair. */
export function readRecentRuns({
  db,
  pairs,
  limit,
}: {
  db: Db;
  pairs: readonly RunPair[];
  limit: number;
}): Promise<WindowRun[][]> {
  return readWindows({
    db,
    count: pairs.length,
    wanted: sql`
      select w.window_index - 1 as window_index, run.*
      from unnest(
        ${sql.param(pairs.map((pair) => pair.systemId))}::text[],
        ${sql.param(pairs.map((pair) => pair.configurationId))}::uuid[]
      ) with ordinality as w(system_id, configuration_id, window_index)
      cross join lateral (
        select ${runColumns} from ${healthCheckRuns} r
        where r.system_id = w.system_id and r.configuration_id = w.configuration_id
        order by r.timestamp desc
        limit ${limit}
      ) run
    `,
  });
}

/** The newest runs of each slice, newest first, one array per wanted slice. */
export function readSliceRuns({
  db,
  slices,
}: {
  db: Db;
  slices: ReadonlyArray<RunSliceRef & { limit: number }>;
}): Promise<WindowRun[][]> {
  return readWindows({
    db,
    count: slices.length,
    wanted: sql`
      select w.window_index - 1 as window_index, run.*
      from unnest(
        ${sql.param(slices.map((slice) => slice.systemId))}::text[],
        ${sql.param(slices.map((slice) => slice.configurationId))}::uuid[],
        ${sql.param(slices.map((slice) => slice.environmentId ?? ""))}::text[],
        ${sql.param(slices.map((slice) => slice.sourceId ?? ""))}::text[],
        ${sql.param(slices.map((slice) => slice.limit))}::int[]
      ) with ordinality as w(system_id, configuration_id, env, src, run_limit, window_index)
      cross join lateral (
        select ${runColumns} from ${healthCheckRuns} r
        where r.system_id = w.system_id and r.configuration_id = w.configuration_id
          and coalesce(r.environment_id, '') = w.env and coalesce(r.source_id, '') = w.src
        order by r.timestamp desc
        limit w.run_limit
      ) run
    `,
  });
}

/**
 * The (system, check) pairs that have stored runs, of these systems or of all of
 * them: a jump from one pair to the next, not a `SELECT DISTINCT` over history.
 */
export async function readRunPairs({
  db,
  systemIds,
}: {
  db: Db;
  systemIds?: readonly string[];
}): Promise<RunPair[]> {
  if (systemIds?.length === 0) return [];
  const query = systemIds
    ? sql`
      with recursive pairs(system_id, configuration_id) as (
        select w.system_id, first.configuration_id
        from unnest(${sql.param([...new Set(systemIds)])}::text[]) as w(system_id)
        cross join lateral (
          select r.configuration_id from ${healthCheckRuns} r
          where r.system_id = w.system_id
          order by r.configuration_id limit 1
        ) first
        union all
        select p.system_id, next.configuration_id
        from pairs p cross join lateral (
          select r.configuration_id from ${healthCheckRuns} r
          where r.system_id = p.system_id and r.configuration_id > p.configuration_id
          order by r.configuration_id limit 1
        ) next
      )
      select system_id, configuration_id from pairs
    `
    : sql`
      with recursive pairs(system_id, configuration_id) as (
        (
          select r.system_id, r.configuration_id from ${healthCheckRuns} r
          order by r.system_id, r.configuration_id limit 1
        )
        union all
        select next.system_id, next.configuration_id
        from pairs p cross join lateral (
          select r.system_id, r.configuration_id from ${healthCheckRuns} r
          where (r.system_id, r.configuration_id) > (p.system_id, p.configuration_id)
          order by r.system_id, r.configuration_id limit 1
        ) next
      )
      select system_id, configuration_id from pairs
    `;
  const { rows } = await db.execute(query);
  return rows.map((row) => {
    const parsed = pairRow.parse(row);
    return { systemId: parsed.system_id, configurationId: parsed.configuration_id };
  });
}
