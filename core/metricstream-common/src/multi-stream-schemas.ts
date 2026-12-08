import { z } from "zod";
import {
  StreamScopeInputSchema,
  StreamScopeResultSchema,
} from "@checkstack/telemetry-common";
import { MAX_METRIC_NAME_CHARS, MetricNameInfoSchema } from "./schemas";

/**
 * Inputs and outputs of the multi-stream reads behind the Signals explorer's
 * Metrics tab. The input extends the shared stream scope and the output
 * carries the scope the read covered (telemetry-common `multi-stream.ts`).
 */

export const ListMetricNamesAcrossStreamsSchema = StreamScopeInputSchema.extend(
  {
    /** Case-insensitive substring filter on the metric name. */
    query: z.string().max(MAX_METRIC_NAME_CHARS).optional(),
    limit: z.number().int().min(1).max(500).default(200),
  },
);
export type ListMetricNamesAcrossStreams = z.infer<
  typeof ListMetricNamesAcrossStreamsSchema
>;

/** A metric name that names the stream it is registered on. */
export const StreamMetricNameSchema = MetricNameInfoSchema.extend({
  streamId: z.string(),
});
export type StreamMetricName = z.infer<typeof StreamMetricNameSchema>;

export const ListMetricNamesAcrossStreamsResultSchema =
  StreamScopeResultSchema.extend({
    /** By name, then stream; one entry per (stream, metric). */
    names: z.array(StreamMetricNameSchema),
  });
export type ListMetricNamesAcrossStreamsResult = z.infer<
  typeof ListMetricNamesAcrossStreamsResultSchema
>;
