import { and, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { CachedScope } from "@checkstack/cache-utils";
import type {
  GetBulkSystemHeartbeatInput,
  HeartbeatBucket,
  HeartbeatStatus,
} from "@checkstack/healthcheck-common";
import * as schema from "./schema";
import { healthCheckAggregates, healthCheckRuns } from "./schema";

/**
 * Bulk heartbeat read (04 K1): the worst run status per system per bucket.
 *
 * Query plan (optimization.md: fix the query first, then cache on the SHARED
 * cache):
 * - Buckets narrower than an hour read raw `health_check_runs` in ONE
 *   set-based `GROUP BY system_id, bucket` over the requested systems, served
 *   by the `(system_id, timestamp)` index.
 * - Buckets of an hour or more read the realtime hourly aggregates instead
 *   (`health_check_aggregates_system_bucket_idx`), which are far fewer rows.
 * - Each system's strip is cached per (system, window, buckets, environment) on
 *   the platform cache for 30 s and evicted when that system's status changes,
 *   so overlapping callers (the wall, the system page, the Systems table) share
 *   entries and every pod sees the same eviction.
 */

/** Freshness ceiling of a cached strip (evicted earlier on a status change). */
export const HEARTBEAT_CACHE_TTL_MS = 30_000;
/** From this bucket width on, the hourly aggregates are fine-grained enough. */
export const HOURLY_TIER_MIN_BUCKET_MS = 3_600_000;
/** Cache key family of every strip (`heartbeat:<systemId>:...`). */
export const HEARTBEAT_KEY_PREFIX = "heartbeat:";

const RANK_STATUS: Readonly<Record<number, HeartbeatStatus>> = {
  1: "healthy",
  2: "degraded",
  3: "unhealthy",
};

export interface HeartbeatPlan {
  fromMs: number;
  toMs: number;
  buckets: number;
  bucketMs: number;
  tier: "raw" | "hourly";
}

/** PURE: bucket width and the table tier a window reads. */
export function planHeartbeat({
  from,
  to,
  buckets,
}: {
  from: Date;
  to: Date;
  buckets: number;
}): HeartbeatPlan {
  const fromMs = from.getTime();
  const toMs = to.getTime();
  const bucketMs = (toMs - fromMs) / buckets;
  return {
    fromMs,
    toMs,
    buckets,
    bucketMs,
    tier: bucketMs >= HOURLY_TIER_MIN_BUCKET_MS ? "hourly" : "raw",
  };
}

/** One grouped row: a system's worst rank (1..3) in one bucket. */
export interface HeartbeatRow {
  systemId: string;
  index: number;
  rank: number;
}

/**
 * PURE: turn grouped rows into exactly `plan.buckets` buckets per requested
 * system (oldest first). Rows outside the strip are clamped onto its edges
 * (an hourly aggregate can start before `from`); several rows for one bucket
 * keep the worst; a bucket without a row is `no_data`.
 */
export function foldHeartbeatRows({
  systemIds,
  plan,
  rows,
}: {
  systemIds: readonly string[];
  plan: HeartbeatPlan;
  rows: readonly HeartbeatRow[];
}): Record<string, HeartbeatBucket[]> {
  const ranks = new Map<string, number[]>();
  for (const id of systemIds) {
    ranks.set(id, Array.from({ length: plan.buckets }, () => 0));
  }
  for (const row of rows) {
    const strip = ranks.get(row.systemId);
    if (!strip) continue;
    const index = Math.min(
      plan.buckets - 1,
      Math.max(0, Math.floor(Number(row.index))),
    );
    const rank = Number(row.rank);
    if (rank > strip[index]) strip[index] = rank;
  }
  const out: Record<string, HeartbeatBucket[]> = {};
  for (const [systemId, strip] of ranks) {
    out[systemId] = strip.map((rank, index) => ({
      start: new Date(plan.fromMs + index * plan.bucketMs).toISOString(),
      status: RANK_STATUS[rank] ?? "no_data",
    }));
  }
  return out;
}

/** PURE: the cache key of one system's strip. */
export function heartbeatCacheKey({
  systemId,
  plan,
  environmentId,
}: {
  systemId: string;
  plan: HeartbeatPlan;
  environmentId: string | null;
}): string {
  return `${HEARTBEAT_KEY_PREFIX}${systemId}:${plan.fromMs}:${plan.toMs}:${plan.buckets}:${environmentId ?? "*"}`;
}

/** PURE: the prefix covering every cached strip of one system. */
export function heartbeatSystemPrefix({ systemId }: { systemId: string }): string {
  return `${HEARTBEAT_KEY_PREFIX}${systemId}:`;
}

export interface HeartbeatReader {
  read(
    input: GetBulkSystemHeartbeatInput,
  ): Promise<Record<string, HeartbeatBucket[]>>;
  /** Evict every cached strip of one system (its status changed). */
  invalidateSystem(systemId: string): Promise<void>;
  /** Evict every cached strip. */
  invalidateAll(): Promise<void>;
}

export function createHeartbeatReader({
  db,
  scope,
}: {
  db: SafeDatabase<typeof schema>;
  scope: CachedScope;
}): HeartbeatReader {
  const loadRaw = async ({
    systemIds,
    plan,
    environmentId,
  }: {
    systemIds: string[];
    plan: HeartbeatPlan;
    environmentId: string | null;
  }): Promise<HeartbeatRow[]> => {
    const t = healthCheckRuns;
    const index = sql<number>`floor((extract(epoch from ${t.timestamp}) * 1000 - ${plan.fromMs}) / ${plan.bucketMs})::int`;
    const rank = sql<number>`max(case ${t.status} when 'unhealthy' then 3 when 'degraded' then 2 else 1 end)::int`;
    const rows = await db
      .select({ systemId: t.systemId, index, rank })
      .from(t)
      .where(
        and(
          inArray(t.systemId, systemIds),
          gte(t.timestamp, new Date(plan.fromMs)),
          lt(t.timestamp, new Date(plan.toMs)),
          environmentId === null
            ? undefined
            : or(eq(t.environmentId, environmentId), isNull(t.environmentId)),
        ),
      )
      .groupBy(sql`1`, sql`2`);
    return rows;
  };

  const loadHourly = async ({
    systemIds,
    plan,
    environmentId,
  }: {
    systemIds: string[];
    plan: HeartbeatPlan;
    environmentId: string | null;
  }): Promise<HeartbeatRow[]> => {
    const t = healthCheckAggregates;
    const index = sql<number>`floor((extract(epoch from ${t.bucketStart}) * 1000 - ${plan.fromMs}) / ${plan.bucketMs})::int`;
    const rank = sql<number>`max(case when ${t.unhealthyCount} > 0 then 3 when ${t.degradedCount} > 0 then 2 when ${t.runCount} > 0 then 1 else 0 end)::int`;
    // An hourly bucket that starts up to an hour before `from` still overlaps it.
    const from = new Date(plan.fromMs - HOURLY_TIER_MIN_BUCKET_MS + 1);
    const rows = await db
      .select({ systemId: t.systemId, index, rank })
      .from(t)
      .where(
        and(
          inArray(t.systemId, systemIds),
          eq(t.bucketSize, "hourly"),
          gte(t.bucketStart, from),
          lt(t.bucketStart, new Date(plan.toMs)),
          environmentId === null
            ? undefined
            : or(eq(t.environmentId, environmentId), isNull(t.environmentId)),
        ),
      )
      .groupBy(sql`1`, sql`2`);
    return rows;
  };

  return {
    read: async (input) => {
      const systemIds = [...new Set(input.systemIds)];
      if (systemIds.length === 0) return {};
      const plan = planHeartbeat({
        from: input.startDate,
        to: input.endDate,
        buckets: input.buckets,
      });
      const environmentId = input.environmentId ?? null;
      const strips = await scope.wrapManyBatched(systemIds, {
        keyFor: (systemId) =>
          heartbeatCacheKey({ systemId, plan, environmentId }),
        ttlMs: HEARTBEAT_CACHE_TTL_MS,
        load: async (missIds) => {
          const rows =
            plan.tier === "raw"
              ? await loadRaw({ systemIds: missIds, plan, environmentId })
              : await loadHourly({ systemIds: missIds, plan, environmentId });
          const folded = foldHeartbeatRows({ systemIds: missIds, plan, rows });
          return missIds.map((id) => folded[id] ?? []);
        },
      });
      const out: Record<string, HeartbeatBucket[]> = {};
      for (const [index, systemId] of systemIds.entries()) {
        out[systemId] = strips[index] ?? [];
      }
      return out;
    },
    invalidateSystem: async (systemId) => {
      await scope.invalidatePrefix(heartbeatSystemPrefix({ systemId }));
    },
    invalidateAll: async () => {
      await scope.invalidatePrefix(HEARTBEAT_KEY_PREFIX);
    },
  };
}
