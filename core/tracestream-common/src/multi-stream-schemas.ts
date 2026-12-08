import { z } from "zod";
import {
  StreamScopeInputSchema,
  StreamScopeResultSchema,
} from "@checkstack/telemetry-common";
import {
  TraceStatusFilterSchema,
  TraceSummarySchema,
} from "./schemas";

/**
 * Inputs and outputs of the multi-stream reads behind the Signals explorer's
 * Traces tab. Every input extends the shared stream scope and every output
 * carries the scope the read covered (telemetry-common `multi-stream.ts`).
 */

/** Keyset cursor across streams: `(startTs, traceId, streamId)` descending. */
export const MultiStreamTraceCursorSchema = z.object({
  startTs: z.coerce.date(),
  traceId: z.string(),
  streamId: z.string(),
});
export type MultiStreamTraceCursor = z.infer<
  typeof MultiStreamTraceCursorSchema
>;

export const SearchTracesAcrossStreamsSchema = StreamScopeInputSchema.extend({
  from: z.coerce.date(),
  to: z.coerce.date(),
  serviceName: z.string().optional(),
  spanName: z.string().optional(),
  status: TraceStatusFilterSchema.optional(),
  minDurationMs: z.number().min(0).optional(),
  traceId: z.string().optional(),
  cursor: MultiStreamTraceCursorSchema.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export type SearchTracesAcrossStreams = z.infer<
  typeof SearchTracesAcrossStreamsSchema
>;

/** A trace summary that names the stream it lives in. */
export const StreamTraceSummarySchema = TraceSummarySchema.extend({
  streamId: z.string(),
});
export type StreamTraceSummary = z.infer<typeof StreamTraceSummarySchema>;

export const SearchTracesAcrossStreamsResultSchema =
  StreamScopeResultSchema.extend({
    /** Newest first across every covered stream. */
    traces: z.array(StreamTraceSummarySchema),
    nextCursor: MultiStreamTraceCursorSchema.nullable(),
  });
export type SearchTracesAcrossStreamsResult = z.infer<
  typeof SearchTracesAcrossStreamsResultSchema
>;

export const ListServicesAcrossStreamsSchema = StreamScopeInputSchema;
export type ListServicesAcrossStreams = z.infer<
  typeof ListServicesAcrossStreamsSchema
>;

/** One service seen in any covered stream. */
export const ScopedTraceServiceSchema = z.object({
  serviceName: z.string(),
  /** Distinct operations, summed over the streams it appears in. */
  operationCount: z.number(),
  lastSeenAt: z.date(),
  /** The covered streams the service appears in. */
  streamIds: z.array(z.string()),
});
export type ScopedTraceService = z.infer<typeof ScopedTraceServiceSchema>;

export const ListServicesAcrossStreamsResultSchema =
  StreamScopeResultSchema.extend({
    services: z.array(ScopedTraceServiceSchema),
  });
export type ListServicesAcrossStreamsResult = z.infer<
  typeof ListServicesAcrossStreamsResultSchema
>;
