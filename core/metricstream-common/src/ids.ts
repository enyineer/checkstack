import { ResourceIdSchema } from "@checkstack/telemetry-common";

/** Id of a metric stream, as returned by `metricstream.listStreams`. */
export const MetricStreamIdSchema = ResourceIdSchema.describe(
  "Id of the metric stream. Find it with the list metric streams tool.",
);
