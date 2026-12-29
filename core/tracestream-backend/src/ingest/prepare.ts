/**
 * Normalize one decoded {@link NormalizedSpan} into a {@link PreparedSpan}: the
 * clamped, byte-capped, storage-ready shape the flush folds. This is where the
 * two ingest-time policies land, at the ONE choke point every source funnels
 * through (OTLP push, native push AND the telemetry sink):
 *
 * - TIMESTAMP CLAMP: `clampSpanTimes` snaps an untrusted start into the trust
 *   window and derives a sane duration (see clamp.ts).
 * - `maxSpanBytes`: a span whose serialized attribute payloads exceed the cap has
 *   those payloads DROPPED (attributes / events / links / resourceAttributes set
 *   to null), keeping the structural span so the trace tree stays intact. DROP
 *   (not truncate) is the documented choice: a partially-truncated attribute
 *   object is more misleading than an absent one, and the span's shape - which
 *   the waterfall needs - is preserved either way. The result flags
 *   `payloadDropped`; the pipeline counts it and records a (deduped)
 *   `span_bytes_exceeded` important event so the drop is visible to operators.
 *
 * All text is made storable first (`@checkstack/ingest-utils`), and the two names
 * are cut to what an index key can hold: a span the database refuses would take
 * the whole flush with it.
 *
 * Pure module: no IO.
 */

import {
  storableKey,
  storableRecord,
  storableText,
} from "@checkstack/ingest-utils";

import { clampSpanTimes } from "@checkstack/tracestream-common";
import type {
  NormalizedSpan,
  TelemetrySpanKind,
  TelemetrySpanStatusCode,
} from "@checkstack/telemetry-common";
import { floorToMinute } from "../storage";

/**
 * Bytes of a name that are kept. Service and operation are both part of the
 * primary keys of the buckets and the catalog, which hold 2704 bytes at most.
 */
const MAX_SPAN_NAME_BYTES = 1024;
const MAX_SERVICE_NAME_BYTES = 512;

/** A clamped, byte-capped span plus the fields the fold derives once. */
export interface PreparedSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  kind: TelemetrySpanKind;
  serviceName: string | null;
  startTs: Date;
  endTs: Date;
  durationMs: number;
  statusCode: TelemetrySpanStatusCode;
  statusMessage: string | null;
  attributes: Record<string, unknown> | null;
  events: NonNullable<NormalizedSpan["events"]> | null;
  links: NonNullable<NormalizedSpan["links"]> | null;
  resourceAttributes: Record<string, unknown> | null;
  /** True when this span has no parent (drives the trace's root service/name). */
  isRoot: boolean;
  /** True when the span's status is `error` (drives error counts + retention). */
  isError: boolean;
  /** `startTs` floored to the minute (the op-bucket key). */
  bucketStart: Date;
  /** Approximate heap bytes, for the buffer's byte budget (OOM guard). */
  estimatedBytes: number;
}

/** The result of preparing a span: the prepared shape + whether payloads were dropped. */
export interface PreparedSpanResult {
  prepared: PreparedSpan;
  /** True when attribute payloads were dropped to honor `maxSpanBytes`. */
  payloadDropped: boolean;
}

/** Approximate the serialized byte size of a JSON-able value (0 when null). */
function jsonBytes(value: unknown): number {
  if (value === null || value === undefined) return 0;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

/**
 * Prepare one normalized span for storage: clamp its timing, break out the
 * service name, and enforce `maxSpanBytes` on the attribute payloads.
 */
export function prepareSpan({
  span,
  observedAt,
  maxSpanBytes,
}: {
  span: NormalizedSpan;
  observedAt: Date;
  maxSpanBytes: number;
}): PreparedSpanResult {
  const { startTs, durationMs } = clampSpanTimes({
    startTs: span.startTs,
    endTs: span.endTs,
    observedAt,
  });
  const endTs = new Date(startTs.getTime() + durationMs);

  const name = storableKey({ text: span.name, maxBytes: MAX_SPAN_NAME_BYTES });
  const serviceName =
    span.resource?.serviceName === undefined
      ? null
      : storableKey({
          text: span.resource.serviceName,
          maxBytes: MAX_SERVICE_NAME_BYTES,
        });
  const resourceAttributes =
    span.resource?.attributes && Object.keys(span.resource.attributes).length > 0
      ? storableRecord(span.resource.attributes)
      : null;

  let attributes = span.attributes ? storableRecord(span.attributes) : null;
  let events =
    span.events?.map((event) => ({
      ...event,
      name: storableText(event.name),
      ...(event.attributes ? { attributes: storableRecord(event.attributes) } : {}),
    })) ?? null;
  let links =
    span.links?.map((link) => ({
      ...link,
      traceId: storableText(link.traceId),
      spanId: storableText(link.spanId),
      ...(link.attributes ? { attributes: storableRecord(link.attributes) } : {}),
    })) ?? null;
  let resAttrs = resourceAttributes;

  // Byte cap over the heavy JSON payloads. When over cap, DROP them (documented).
  const payloadBytes =
    jsonBytes(attributes) +
    jsonBytes(events) +
    jsonBytes(links) +
    jsonBytes(resAttrs);
  let payloadDropped = false;
  if (payloadBytes > maxSpanBytes) {
    attributes = null;
    events = null;
    links = null;
    resAttrs = null;
    payloadDropped = true;
  }

  const statusCode = span.status?.code ?? "unset";
  const parentSpanId = span.parentSpanId ?? null;

  const prepared: PreparedSpan = {
    traceId: span.traceId,
    spanId: span.spanId,
    parentSpanId,
    name,
    kind: span.kind,
    serviceName,
    startTs,
    endTs,
    durationMs,
    statusCode,
    statusMessage:
      span.status?.message === undefined ? null : storableText(span.status.message),
    attributes,
    events,
    links,
    resourceAttributes: resAttrs,
    isRoot: parentSpanId === null,
    isError: statusCode === "error",
    bucketStart: floorToMinute(startTs),
    estimatedBytes:
      96 +
      name.length +
      (serviceName?.length ?? 0) +
      (payloadDropped ? 0 : payloadBytes),
  };

  return { prepared, payloadDropped };
}
