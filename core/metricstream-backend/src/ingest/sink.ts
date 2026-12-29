import { IngestBuffer, type FlushLoop } from "@checkstack/ingest-utils";
import type { NormalizedDatapoint } from "@checkstack/metricstream-common";
import type {
  MetricIngestSink,
  IngestSinkResult,
} from "../sources/ingest-sink";
import { storableText } from "@checkstack/ingest-utils/host";
import {
  clampDatapointTs,
  MAX_METRIC_NAME_CHARS,
} from "@checkstack/metricstream-common";

/** A buffered datapoint tagged with its owning stream (the buffer's item type). */
export interface BufferedDatapoint {
  streamId: string;
  datapoint: NormalizedDatapoint;
}

/**
 * Approximate the heap bytes a buffered datapoint occupies, so the buffer's byte
 * budget (the OOM guard) is meaningful. Rough but monotonic in the payload size:
 * the name + each label key/value + a fixed per-row overhead for the numbers and
 * object headers.
 */
export function estimateDatapointBytes(item: BufferedDatapoint): number {
  let bytes = 48 + item.streamId.length + item.datapoint.name.length;
  for (const [key, value] of Object.entries(item.datapoint.labels)) {
    bytes += key.length + value.length + 8;
  }
  return bytes;
}

/**
 * A datapoint as it can be stored, or undefined when it cannot be. One value or
 * text the database (or a later read) refuses would take the datapoints of
 * everybody else in the same flush with it, so it ends here. A name over the
 * limit is refused, not cut: two metrics must not become one.
 */
function storableDatapoint({
  datapoint,
  observedAt,
}: {
  datapoint: NormalizedDatapoint;
  observedAt: Date;
}): NormalizedDatapoint | undefined {
  const name = storableText(datapoint.name);
  if (
    !Number.isFinite(datapoint.value) ||
    name.length === 0 ||
    // In bytes: the name is part of an index, whose keys are limited in bytes.
    Buffer.byteLength(name) > MAX_METRIC_NAME_CHARS
  ) {
    return undefined;
  }
  return {
    ...datapoint,
    name,
    unit: datapoint.unit === undefined ? undefined : storableText(datapoint.unit),
    labels: Object.fromEntries(
      Object.entries(datapoint.labels).map(([key, value]) => [
        storableText(key),
        storableText(value),
      ]),
    ),
    ts: clampDatapointTs({ ts: datapoint.ts, observedAt }),
    exemplars: datapoint.exemplars?.filter(({ value }) => Number.isFinite(value)),
  };
}

/**
 * The shared ingest sink: normalize -> buffer (fair-share, byte-capped) -> flush
 * loop. Both push and pull sources write here. The sink OWNS the per-pod buffer
 * and triggers a size-based flush; the actual drain -> fold -> persist is the
 * injected `runCycle` on the {@link FlushLoop} (wired in `registerIngest`).
 *
 * STATE & SCALE: the buffer is a short-lived pod-local write buffer, never a
 * queryable source of truth. Each pod buffers and flushes its own intake; the
 * durable record is the flush's Postgres writes.
 */
export function createMetricSink({
  buffer,
  flushLoop,
  flushThreshold,
}: {
  buffer: IngestBuffer<BufferedDatapoint>;
  flushLoop: FlushLoop;
  /** Trigger a flush once the buffer holds at least this many datapoints. */
  flushThreshold: number;
}): MetricIngestSink {
  return {
    ingest({ streamId, datapoints, now }): IngestSinkResult {
      // The ONE place both push and pull sources funnel through, so no source
      // parser can let a value that cannot be stored or an out-of-range
      // timestamp (see clamp.ts) reach a bucket.
      const observedAt = now ?? new Date();
      const items: BufferedDatapoint[] = [];
      for (const received of datapoints) {
        const datapoint = storableDatapoint({ datapoint: received, observedAt });
        if (datapoint) items.push({ streamId, datapoint });
      }
      const invalid = datapoints.length - items.length;
      if (items.length === 0) return { accepted: 0, rejected: 0, invalid };
      const { accepted, rejected } = buffer.push({ key: streamId, items });
      if (buffer.size >= flushThreshold) {
        void flushLoop.flushNow();
      }
      return { accepted, rejected, invalid };
    },
  };
}
