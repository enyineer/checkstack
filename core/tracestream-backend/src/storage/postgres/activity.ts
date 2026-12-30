import type { ScopedQueryRunner } from "@checkstack/backend-api";
import { eq, inArray, sql } from "drizzle-orm";
import { rateAfterFlushSql } from "@checkstack/telemetry-backend-api";
import * as schema from "../../schema";
import { traceStreamActivity } from "../../schema";
import type { ActivityStore, TraceStreamActivity } from "../ports";
import { whileStreamExists } from "./ownership";

type Runner = ScopedQueryRunner<typeof schema>;

export function createActivityStore({ runner }: { runner: Runner }): ActivityStore {
  return {
    async touch({
      streamId,
      receivedAt,
      received,
      droppedSpans = 0,
      droppedTraces = 0,
    }) {
      await whileStreamExists({
        runner,
        streamId,
        write: (tx) =>
          tx
            .insert(traceStreamActivity)
            .values({
              streamId,
              lastReceivedAt: receivedAt,
              approxSpansPerMinute: received,
              droppedSpansCount: droppedSpans,
              droppedTracesCount: droppedTraces,
            })
            .onConflictDoUpdate({
              target: [traceStreamActivity.streamId],
              set: {
                lastReceivedAt: sql`greatest(${traceStreamActivity.lastReceivedAt}, excluded.last_received_at)`,
                approxSpansPerMinute: rateAfterFlushSql({
                  rate: traceStreamActivity.approxSpansPerMinute,
                  lastFlushAt: traceStreamActivity.lastReceivedAt,
                  flushAt: sql`excluded.last_received_at`,
                  received: sql`excluded.approx_spans_per_minute`,
                }),
                droppedSpansCount: sql`${traceStreamActivity.droppedSpansCount} + excluded.dropped_spans_count`,
                droppedTracesCount: sql`${traceStreamActivity.droppedTracesCount} + excluded.dropped_traces_count`,
              },
            }),
      });
    },

    async addInTransitDrops({ streamId, dropped }) {
      if (!Number.isFinite(dropped) || dropped <= 0) return;
      await whileStreamExists({
        runner,
        streamId,
        write: (tx) =>
          tx
            .insert(traceStreamActivity)
            .values({ streamId, droppedInTransitCount: dropped })
            .onConflictDoUpdate({
              target: [traceStreamActivity.streamId],
              set: {
                droppedInTransitCount: sql`${traceStreamActivity.droppedInTransitCount} + excluded.dropped_in_transit_count`,
              },
            }),
      });
    },

    async read({ streamId }) {
      const [row] = await runner
        .select()
        .from(traceStreamActivity)
        .where(eq(traceStreamActivity.streamId, streamId))
        .limit(1);
      if (!row) return null;
      return {
        streamId: row.streamId,
        lastReceivedAt: row.lastReceivedAt,
        approxSpansPerMinute: Math.round(row.approxSpansPerMinute),
        droppedSpansCount: Number(row.droppedSpansCount),
        droppedTracesCount: Number(row.droppedTracesCount),
        droppedInTransitCount: Number(row.droppedInTransitCount),
      } satisfies TraceStreamActivity;
    },

    async listActivity() {
      return runner
        .select({
          streamId: traceStreamActivity.streamId,
          lastReceivedAt: traceStreamActivity.lastReceivedAt,
        })
        .from(traceStreamActivity);
    },

    async lastReceivedForStreams({ streamIds }) {
      const out = new Map<string, Date | null>();
      if (streamIds.length === 0) return out;
      const rows = await runner
        .select({
          streamId: traceStreamActivity.streamId,
          lastReceivedAt: traceStreamActivity.lastReceivedAt,
        })
        .from(traceStreamActivity)
        .where(inArray(traceStreamActivity.streamId, streamIds));
      for (const row of rows) out.set(row.streamId, row.lastReceivedAt);
      return out;
    },

    async deleteAllForStream({ streamId }) {
      await runner
        .delete(traceStreamActivity)
        .where(eq(traceStreamActivity.streamId, streamId));
    },
  };
}
