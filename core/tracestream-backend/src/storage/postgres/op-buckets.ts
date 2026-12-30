import type { SafeDatabase, ScopedQueryRunner } from "@checkstack/backend-api";
import {
  withScopedTransaction,
  tdigestStateFromValues,
  mergeTDigestStates,
  percentileFromState,
  type TDigestState,
} from "@checkstack/backend-api";
import { and, asc, eq, gte, lt, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import type {
  BucketGrain,
  TraceOpBucket,
  TraceTopService,
} from "@checkstack/tracestream-common";
import * as schema from "../../schema";
import {
  traceOpMinuteBuckets,
  traceOpHourlyBuckets,
} from "../../schema";
import type {
  OpBucketFoldInput,
  OpBucketStore,
  TraceWindowLatency,
} from "../ports";
import {
  chunk,
  floorToHour,
  ROLLUP_BUCKET_BATCH,
  STORAGE_CHUNK_SIZE,
  RETENTION_DELETE_BATCH,
} from "../time";

type Db = SafeDatabase<typeof schema>;
type Runner = ScopedQueryRunner<typeof schema>;

/** p95 percentile read from a stored (merged) digest. */
const P95 = 0.95;

/** One tier's bucket table (minute or hourly). */
type BucketTable = typeof traceOpMinuteBuckets | typeof traceOpHourlyBuckets;

function tierTable(grain: BucketGrain): BucketTable {
  return grain === "hour" ? traceOpHourlyBuckets : traceOpMinuteBuckets;
}

/** A `(service, op, bucketStart)` key identifying one bucket row. */
interface BucketKey {
  serviceName: string;
  spanName: string;
  bucketStart: Date;
}

function keyOf(k: BucketKey): string {
  return `${k.serviceName}\u0000${k.spanName}\u0000${k.bucketStart.getTime()}`;
}

/** A minute contribution pre-folded from same-key folds within one flush. */
interface MinuteAgg {
  serviceName: string;
  spanName: string;
  bucketStart: Date;
  durationsMs: number[];
  errorCount: number;
}

/** Pre-fold same-key minute contributions (dup ON CONFLICT target guard). */
function foldMinute(folds: OpBucketFoldInput[]): MinuteAgg[] {
  const byKey = new Map<string, MinuteAgg>();
  for (const f of folds) {
    if (f.durationsMs.length === 0) continue;
    const key = keyOf(f);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        serviceName: f.serviceName,
        spanName: f.spanName,
        bucketStart: f.bucketStart,
        durationsMs: [...f.durationsMs],
        errorCount: f.errorCount,
      });
      continue;
    }
    existing.durationsMs.push(...f.durationsMs);
    existing.errorCount += f.errorCount;
  }
  // In key order, so two pods writing the same buckets cannot deadlock.
  return [...byKey]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([, bucket]) => bucket);
}

/**
 * Read existing digest states for a set of bucket keys in one tier, returning a
 * map keyed by {@link keyOf}. Used for merge-on-write (the digest cannot be
 * merged in SQL, so it is read, merged in JS, and written back).
 */
async function readDigests({
  runner,
  table,
  streamId,
  keys,
}: {
  runner: Runner;
  table: BucketTable;
  streamId: string;
  keys: BucketKey[];
}): Promise<Map<string, TDigestState | null>> {
  const out = new Map<string, TDigestState | null>();
  for (const part of chunk({ items: keys, size: STORAGE_CHUNK_SIZE })) {
    const rows = await runner
      .select({
        serviceName: table.serviceName,
        spanName: table.spanName,
        bucketStart: table.bucketStart,
        digest: table.digest,
      })
      .from(table)
      .where(
        and(
          eq(table.streamId, streamId),
          sql`(${table.serviceName}, ${table.spanName}, ${table.bucketStart}) in (${sql.join(
            part.map((k) => sql`(${k.serviceName}, ${k.spanName}, ${k.bucketStart})`),
            sql`, `,
          )})`,
        ),
      );
    for (const r of rows) {
      out.set(
        keyOf({
          serviceName: r.serviceName,
          spanName: r.spanName,
          bucketStart: r.bucketStart,
        }),
        r.digest,
      );
    }
  }
  return out;
}

export function createOpBucketStore({
  runner,
  db,
}: {
  /** Runs the fold/query/delete statements (the scoped db OR a flush txn). */
  runner: Runner;
  /** The scoped db, for `rollupMinuteToHourly`'s own per-batch transaction. */
  db: Db;
}): OpBucketStore {
  return {
    async foldSpans({ folds }) {
      if (folds.length === 0) return;
      const rows = foldMinute(folds);
      for (const part of chunk({ items: rows, size: STORAGE_CHUNK_SIZE })) {
        // Read-modify-write for the digest: the t-digest cannot be merged in
        // SQL, so existing centroids are read, merged with this flush's samples
        // in JS, and written back. Counts/sum/min/max still fold race-free via
        // SQL arithmetic on conflict. A concurrent writer to the SAME bucket
        // between this read and the upsert can drop the OTHER writer's digest
        // samples (its counts still add) - the same approximate, healthcheck-
        // level guarantee p95 already carries.
        const existing = await readDigests({
          runner,
          table: traceOpMinuteBuckets,
          streamId: folds[0].streamId,
          keys: part,
        });
        const values = part.map((r) => {
          const streamId = folds[0].streamId;
          const incoming = tdigestStateFromValues(r.durationsMs);
          const digest = mergeTDigestStates([existing.get(keyOf(r)), incoming]);
          return {
            streamId,
            serviceName: r.serviceName,
            spanName: r.spanName,
            bucketStart: r.bucketStart,
            spanCount: r.durationsMs.length,
            errorCount: r.errorCount,
            durSumMs: sum(r.durationsMs),
            durMinMs: Math.min(...r.durationsMs),
            durMaxMs: Math.max(...r.durationsMs),
            digest,
          };
        });
        await runner
          .insert(traceOpMinuteBuckets)
          .values(values)
          .onConflictDoUpdate({
            target: [
              traceOpMinuteBuckets.streamId,
              traceOpMinuteBuckets.serviceName,
              traceOpMinuteBuckets.spanName,
              traceOpMinuteBuckets.bucketStart,
            ],
            set: {
              spanCount: sql`${traceOpMinuteBuckets.spanCount} + excluded.span_count`,
              errorCount: sql`${traceOpMinuteBuckets.errorCount} + excluded.error_count`,
              durSumMs: sql`${traceOpMinuteBuckets.durSumMs} + excluded.dur_sum_ms`,
              durMinMs: sql`least(${traceOpMinuteBuckets.durMinMs}, excluded.dur_min_ms)`,
              durMaxMs: sql`greatest(${traceOpMinuteBuckets.durMaxMs}, excluded.dur_max_ms)`,
              // Already merged (existing + incoming) in JS above.
              digest: sql`excluded.digest`,
            },
          });
      }
    },

    async rollupMinuteToHourly({
      streamId,
      minuteCutoff,
      batchSize = ROLLUP_BUCKET_BATCH,
    }) {
      let total = 0;
      for (;;) {
        // Fold a bounded batch of minute rows into hourly AND delete the SAME
        // rows in ONE transaction: a crash between the two would otherwise
        // double-count on the BullMQ retry. Committed batches have already
        // dropped their minute rows, so a retry never re-folds them (idempotent).
        const processed = await withScopedTransaction({
          db,
          run: async (tx) => {
          const batch = tx
            .select({
              serviceName: traceOpMinuteBuckets.serviceName,
              spanName: traceOpMinuteBuckets.spanName,
              bucketStart: traceOpMinuteBuckets.bucketStart,
            })
            .from(traceOpMinuteBuckets)
            .where(
              and(
                eq(traceOpMinuteBuckets.streamId, streamId),
                lt(traceOpMinuteBuckets.bucketStart, minuteCutoff),
              ),
            )
            .orderBy(asc(traceOpMinuteBuckets.bucketStart))
            .limit(batchSize);
          // The delete returns the rows it removed, and only those are folded:
          // a late span written between a read and a delete would be lost.
          const source = await tx
            .delete(traceOpMinuteBuckets)
            .where(
              and(
                eq(traceOpMinuteBuckets.streamId, streamId),
                sql`(${traceOpMinuteBuckets.serviceName}, ${traceOpMinuteBuckets.spanName}, ${traceOpMinuteBuckets.bucketStart}) in ${batch}`,
              ),
            )
            .returning();
          if (source.length === 0) return 0;

          // Pre-aggregate minute rows that fold into the SAME hourly bucket
          // within this batch (Postgres rejects a duplicate ON CONFLICT target);
          // minute digests are MERGED into the hourly digest.
          const byBucket = new Map<
            string,
            (typeof traceOpHourlyBuckets)["$inferInsert"]
          >();
          for (const r of source) {
            const hourStart = floorToHour(r.bucketStart);
            const key = keyOf({
              serviceName: r.serviceName,
              spanName: r.spanName,
              bucketStart: hourStart,
            });
            const existing = byBucket.get(key);
            if (!existing) {
              byBucket.set(key, {
                streamId,
                serviceName: r.serviceName,
                spanName: r.spanName,
                bucketStart: hourStart,
                spanCount: Number(r.spanCount),
                errorCount: Number(r.errorCount),
                durSumMs: r.durSumMs,
                durMinMs: r.durMinMs,
                durMaxMs: r.durMaxMs,
                digest: r.digest,
              });
              continue;
            }
            existing.spanCount = Number(existing.spanCount) + Number(r.spanCount);
            existing.errorCount =
              Number(existing.errorCount) + Number(r.errorCount);
            existing.durSumMs = Number(existing.durSumMs) + r.durSumMs;
            existing.durMinMs = minNullable(existing.durMinMs ?? null, r.durMinMs);
            existing.durMaxMs = maxNullable(existing.durMaxMs ?? null, r.durMaxMs);
            existing.digest = mergeTDigestStates([
              existing.digest ?? null,
              r.digest,
            ]);
          }

          // Merge in any digest already stored on the target hourly rows (so a
          // second rollup batch into the same hour keeps the earlier samples).
          const hourlyExisting = await readDigests({
            runner: tx,
            table: traceOpHourlyBuckets,
            streamId,
            keys: [...byBucket.values()].map((b) => ({
              serviceName: b.serviceName,
              spanName: b.spanName,
              bucketStart: b.bucketStart as Date,
            })),
          });
          for (const entry of byBucket.values()) {
            const prior = hourlyExisting.get(
              keyOf({
                serviceName: entry.serviceName,
                spanName: entry.spanName,
                bucketStart: entry.bucketStart as Date,
              }),
            );
            entry.digest = mergeTDigestStates([prior, entry.digest ?? null]);
          }

          for (const part of chunk({
            items: [...byBucket.values()],
            size: STORAGE_CHUNK_SIZE,
          })) {
            await tx
              .insert(traceOpHourlyBuckets)
              .values(part)
              .onConflictDoUpdate({
                target: [
                  traceOpHourlyBuckets.streamId,
                  traceOpHourlyBuckets.serviceName,
                  traceOpHourlyBuckets.spanName,
                  traceOpHourlyBuckets.bucketStart,
                ],
                set: {
                  spanCount: sql`${traceOpHourlyBuckets.spanCount} + excluded.span_count`,
                  errorCount: sql`${traceOpHourlyBuckets.errorCount} + excluded.error_count`,
                  durSumMs: sql`${traceOpHourlyBuckets.durSumMs} + excluded.dur_sum_ms`,
                  durMinMs: sql`least(${traceOpHourlyBuckets.durMinMs}, excluded.dur_min_ms)`,
                  durMaxMs: sql`greatest(${traceOpHourlyBuckets.durMaxMs}, excluded.dur_max_ms)`,
                  // Already merged (prior hourly + this batch) in JS above.
                  digest: sql`excluded.digest`,
                },
              });
          }

          return source.length;
        },
        });
        total += processed;
        if (processed < batchSize) break;
      }
      return total;
    },

    async queryBuckets({ streamId, serviceName, spanName, from, to, grain }) {
      // The RAW rows (not a SQL group-by): several (service, op) rows can
      // share a bucketStart when the query is not service/op-scoped, and their
      // digests must be MERGED in JS (SQL cannot merge t-digests) to get one p95.
      const readTier = (tier: BucketGrain) => {
        const table = tierTable(tier);
        return runner
          .select({
            bucketStart: table.bucketStart,
            spanCount: table.spanCount,
            errorCount: table.errorCount,
            durSumMs: table.durSumMs,
            durMinMs: table.durMinMs,
            durMaxMs: table.durMaxMs,
            digest: table.digest,
          })
          .from(table)
          .where(
            and(
              eq(table.streamId, streamId),
              gte(table.bucketStart, grain === "hour" ? floorToHour(from) : from),
              lt(table.bucketStart, to),
              serviceName === undefined
                ? undefined
                : eq(table.serviceName, serviceName),
              spanName === undefined ? undefined : eq(table.spanName, spanName),
            ),
          );
      };
      // One statement for both tiers: a rollup in between could otherwise move a
      // row from the one to the other, and it would be missing or count twice.
      const rows = await (grain === "hour"
        ? unionAll(readTier("hour"), readTier("minute"))
        : readTier("minute"));

      interface Acc {
        bucketStart: Date;
        spanCount: number;
        errorCount: number;
        durSumMs: number;
        durMinMs: number | null;
        durMaxMs: number | null;
        digests: Array<TDigestState | null>;
      }
      const byBucket = new Map<number, Acc>();
      for (const r of rows) {
        const bucketStart = grain === "hour" ? floorToHour(r.bucketStart) : r.bucketStart;
        const t = bucketStart.getTime();
        let acc = byBucket.get(t);
        if (!acc) {
          acc = {
            bucketStart,
            spanCount: 0,
            errorCount: 0,
            durSumMs: 0,
            durMinMs: null,
            durMaxMs: null,
            digests: [],
          };
          byBucket.set(t, acc);
        }
        acc.spanCount += Number(r.spanCount);
        acc.errorCount += Number(r.errorCount);
        acc.durSumMs += r.durSumMs;
        acc.durMinMs = minNullable(acc.durMinMs, r.durMinMs);
        acc.durMaxMs = maxNullable(acc.durMaxMs, r.durMaxMs);
        acc.digests.push(r.digest);
      }

      return [...byBucket.values()]
        .toSorted((a, b) => a.bucketStart.getTime() - b.bucketStart.getTime())
        .map((acc): TraceOpBucket => {
          const merged = mergeTDigestStates(acc.digests);
          return {
            bucketStart: acc.bucketStart,
            spanCount: acc.spanCount,
            errorCount: acc.errorCount,
            durSumMs: acc.durSumMs,
            durMinMs: acc.durMinMs,
            durMaxMs: acc.durMaxMs,
            // Real p95 from the merged digest; null only when no digest is
            // present (e.g. pre-upgrade rows written before p95 was stored).
            p95Ms: percentileFromState({ state: merged, q: P95 }),
          };
        });
    },

    async queryWindowLatency({ streamId, serviceName, spanName, from, to }) {
      // Fetch the RAW rows so their t-digests can be MERGED in JS (SQL cannot
      // merge t-digests) into ONE window digest - averaging per-bucket p95s is
      // statistically wrong. Counts/sum fold by SQL arithmetic below in JS.
      const readTier = (tier: BucketGrain) => {
        const table = tierTable(tier);
        return runner
          .select({
            spanCount: table.spanCount,
            errorCount: table.errorCount,
            durSumMs: table.durSumMs,
            durMinMs: table.durMinMs,
            durMaxMs: table.durMaxMs,
            digest: table.digest,
          })
          .from(table)
          .where(
            and(
              eq(table.streamId, streamId),
              eq(table.serviceName, serviceName),
              spanName === undefined ? undefined : eq(table.spanName, spanName),
              gte(table.bucketStart, tier === "hour" ? floorToHour(from) : from),
              lt(table.bucketStart, to),
            ),
          );
      };
      // Both tiers in ONE statement: a bucket is in exactly one of them, and a
      // rollup in between two reads could move it.
      const rows = await unionAll(readTier("minute"), readTier("hour"));

      let spanCount = 0;
      let errorCount = 0;
      let durSumMs = 0;
      let durMinMs: number | null = null;
      let durMaxMs: number | null = null;
      const digests: Array<TDigestState | null> = [];
      for (const r of rows) {
        spanCount += Number(r.spanCount);
        errorCount += Number(r.errorCount);
        durSumMs += r.durSumMs;
        durMinMs = minNullable(durMinMs, r.durMinMs);
        durMaxMs = maxNullable(durMaxMs, r.durMaxMs);
        digests.push(r.digest);
      }

      const result: TraceWindowLatency = {
        spanCount,
        errorCount,
        durSumMs,
        durMinMs,
        durMaxMs,
        // p95 of the digest merged across EVERY bucket in the window; null when
        // no digest is present (empty window, or pre-p95 rows).
        p95Ms:
          spanCount === 0
            ? null
            : percentileFromState({ state: mergeTDigestStates(digests), q: P95 }),
      };
      return result;
    },

    async sumWindowCounts({ streamId, from, to }) {
      // Pure SQL SUM - never fetches the per-bucket digest blobs (see the port
      // doc). One row per tier, in one statement (see queryWindowLatency).
      const sumTier = (tier: BucketGrain) => {
        const table = tierTable(tier);
        return runner
          .select({
            spanCount: sql<string>`coalesce(sum(${table.spanCount}), 0)`,
            errorSpanCount: sql<string>`coalesce(sum(${table.errorCount}), 0)`,
          })
          .from(table)
          .where(
            and(
              eq(table.streamId, streamId),
              gte(table.bucketStart, tier === "hour" ? floorToHour(from) : from),
              lt(table.bucketStart, to),
            ),
          );
      };
      let spanCount = 0;
      let errorSpanCount = 0;
      for (const row of await unionAll(sumTier("minute"), sumTier("hour"))) {
        spanCount += Number(row.spanCount);
        errorSpanCount += Number(row.errorSpanCount);
      }
      return { spanCount, errorSpanCount };
    },

    async topServices({ streamId, since, limit }) {
      const readTier = (tier: BucketGrain) => {
        const table = tierTable(tier);
        return runner
          .select({
            serviceName: table.serviceName,
            spanCount: sql<string>`coalesce(sum(${table.spanCount}), 0)`,
          })
          .from(table)
          .where(
            and(
              eq(table.streamId, streamId),
              gte(table.bucketStart, tier === "hour" ? floorToHour(since) : since),
            ),
          )
          .groupBy(table.serviceName);
      };
      const byService = new Map<string, number>();
      for (const r of await unionAll(readTier("minute"), readTier("hour"))) {
        byService.set(
          r.serviceName,
          (byService.get(r.serviceName) ?? 0) + Number(r.spanCount),
        );
      }
      return [...byService.entries()]
        .map(([serviceName, spanCount]): TraceTopService => ({
          serviceName,
          spanCount,
        }))
        .toSorted((a, b) => b.spanCount - a.spanCount)
        .slice(0, limit);
    },

    async deleteHourlyBefore({
      streamId,
      cutoff,
      limit = RETENTION_DELETE_BATCH,
    }) {
      let deleted = 0;
      for (;;) {
        const doomed = await runner
          .select({
            serviceName: traceOpHourlyBuckets.serviceName,
            spanName: traceOpHourlyBuckets.spanName,
            bucketStart: traceOpHourlyBuckets.bucketStart,
          })
          .from(traceOpHourlyBuckets)
          .where(
            and(
              eq(traceOpHourlyBuckets.streamId, streamId),
              lt(traceOpHourlyBuckets.bucketStart, cutoff),
            ),
          )
          .limit(limit);
        if (doomed.length === 0) break;
        for (const part of chunk({ items: doomed, size: STORAGE_CHUNK_SIZE })) {
          await runner.delete(traceOpHourlyBuckets).where(
            sql`(${traceOpHourlyBuckets.streamId}, ${traceOpHourlyBuckets.serviceName}, ${traceOpHourlyBuckets.spanName}, ${traceOpHourlyBuckets.bucketStart}) in (${sql.join(
              part.map(
                (p) =>
                  sql`(${streamId}, ${p.serviceName}, ${p.spanName}, ${p.bucketStart})`,
              ),
              sql`, `,
            )})`,
          );
        }
        deleted += doomed.length;
        if (doomed.length < limit) break;
      }
      return deleted;
    },

    async deleteAllForStream({ streamId }) {
      await runner
        .delete(traceOpMinuteBuckets)
        .where(eq(traceOpMinuteBuckets.streamId, streamId));
      await runner
        .delete(traceOpHourlyBuckets)
        .where(eq(traceOpHourlyBuckets.streamId, streamId));
    },
  };
}

function sum(values: number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

function minNullable(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

function maxNullable(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}
