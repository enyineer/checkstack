import { z } from "zod";
import { SEVERITY_BANDS } from "./severity";
import { ResourceIdSchema } from "@checkstack/common";
import {
  StreamScopeInputSchema,
  StreamScopeResultSchema,
} from "@checkstack/telemetry-common";
import {
  BucketGrainSchema,
  EventCursorSchema,
  LogEventSchema,
  LogPatternSchema,
  SeverityBandSchema,
  SeverityBucketPointSchema,
} from "./schemas";

/**
 * Inputs and outputs of the multi-stream reads behind the Signals explorer's
 * Logs tab. Every input extends the shared stream scope (explicit streams,
 * streams linked to systems, or every stream) and every output carries the
 * scope the read actually covered (see `multi-stream.ts` in telemetry-common).
 */

export const SearchEventsAcrossStreamsSchema = StreamScopeInputSchema.extend({
  text: z.string().max(500).optional(),
  severityBands: z
    .array(SeverityBandSchema)
    .max(SEVERITY_BANDS.length)
    .optional(),
  patternId: ResourceIdSchema.optional(),
  traceId: z.string().min(1).max(128).optional(),
  from: z.coerce.date(),
  to: z.coerce.date(),
  cursor: EventCursorSchema.optional(),
  limit: z.number().int().min(1).max(200).default(100),
});
export type SearchEventsAcrossStreams = z.infer<
  typeof SearchEventsAcrossStreamsSchema
>;

export const SearchEventsAcrossStreamsResultSchema =
  StreamScopeResultSchema.extend({
    /** Newest first across every covered stream; each event names its stream. */
    events: z.array(LogEventSchema),
    nextCursor: EventCursorSchema.nullable(),
  });
export type SearchEventsAcrossStreamsResult = z.infer<
  typeof SearchEventsAcrossStreamsResultSchema
>;

export const SeverityBucketsAcrossStreamsSchema = StreamScopeInputSchema.extend(
  {
    from: z.coerce.date(),
    to: z.coerce.date(),
    grain: BucketGrainSchema.optional(),
  },
);
export type SeverityBucketsAcrossStreams = z.infer<
  typeof SeverityBucketsAcrossStreamsSchema
>;

export const SeverityBucketsAcrossStreamsResultSchema =
  StreamScopeResultSchema.extend({
    grain: BucketGrainSchema,
    /** Counts summed over every covered stream, per bucket and band. */
    points: z.array(SeverityBucketPointSchema),
  });
export type SeverityBucketsAcrossStreamsResult = z.infer<
  typeof SeverityBucketsAcrossStreamsResultSchema
>;

export const ListPatternsAcrossStreamsSchema = StreamScopeInputSchema.extend({
  limit: z.number().int().min(1).max(200).default(50),
  bands: z.array(SeverityBandSchema).max(SEVERITY_BANDS.length).optional(),
});
export type ListPatternsAcrossStreams = z.infer<
  typeof ListPatternsAcrossStreamsSchema
>;

export const ListPatternsAcrossStreamsResultSchema =
  StreamScopeResultSchema.extend({
    /** Patterns of every covered stream, by volume (highest first). */
    patterns: z.array(LogPatternSchema),
  });
export type ListPatternsAcrossStreamsResult = z.infer<
  typeof ListPatternsAcrossStreamsResultSchema
>;
