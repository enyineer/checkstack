import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "../schema";
import {
  countStreamSeries,
  selectExistingSeriesIds,
  insertNewSeries,
  touchSeriesLastSeen,
} from "./series";
import {
  upsertMetricNames,
  decrementSeriesCount,
  listMetricNames,
} from "./names";
import {
  upsertMinuteBuckets,
  readWindowAggregate,
  readPerSeriesWindowAggregates,
  readCumulativeBaselines,
  readCumulativePoints,
} from "./buckets";
import { touchStreamActivity, readStreamActivity } from "./activity";
import { updateSeriesExemplars, readSeriesExemplars } from "./exemplars";
import { lockStream } from "./ownership";

export * from "./time";
export * from "./series-id";
export * from "./cardinality";
export * from "./series";
export * from "./names";
export * from "./buckets";
export * from "./activity";
export * from "./exemplars";
export * from "./ownership";

/**
 * The storage seam shared by the ingest, health and API areas. Every helper
 * takes an explicit `runner` (the scoped db or a flush transaction), so the
 * ingest path composes them into ONE `withScopedTransaction`. `db` is exposed so
 * callers can open that transaction.
 */
export function createStorage({ db }: { db: SafeDatabase<typeof schema> }) {
  return {
    db,
    lockStream,
    // series
    countStreamSeries,
    selectExistingSeriesIds,
    insertNewSeries,
    touchSeriesLastSeen,
    // names
    upsertMetricNames,
    decrementSeriesCount,
    listMetricNames,
    // buckets
    upsertMinuteBuckets,
    readWindowAggregate,
    readPerSeriesWindowAggregates,
    readCumulativeBaselines,
    readCumulativePoints,
      // activity
    touchStreamActivity,
    readStreamActivity,
    // exemplars
    updateSeriesExemplars,
    readSeriesExemplars,
  };
}

export type Storage = ReturnType<typeof createStorage>;
