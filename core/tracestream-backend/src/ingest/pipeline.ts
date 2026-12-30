/**
 * The per-pod trace ingest pipeline: admit -> buffer -> flush. Endpoints and the
 * telemetry sink call {@link IngestPipeline.ingest} with already-decoded
 * {@link NormalizedSpan}s; a 500ms timer (or a >=1000-span buffer) drives the
 * flush, which folds each stream's drained spans and writes them through the
 * storage ports, then fans out post-commit effects (cap / rate-limit important
 * events, a debounced activity signal).
 *
 * STATE & SCALE: the buffer, rate limiter and per-stream debounce/dedup state are
 * pod-local, short-lived write bookkeeping - never a queryable source of truth.
 * Each pod folds its own intake into the shared Postgres tables; a durable read
 * is identical on every pod. See state-and-scale.md.
 *
 * LATE SPANS: no decision-cache check runs here. A span that arrives after its
 * trace was tail-sampling-decided is stored + folds into the summary normally; the
 * summary store makes a sampled-out trace undecided again when that span is a
 * reason to keep it.
 *
 * ATOMIC FLUSH: a stream's flush writes (spans, summary, op buckets, catalog,
 * activity) run inside ONE transaction via `storage.withFlushTransaction`, so
 * either all commit or none do. That is what makes a failed flush safe to repeat
 * (`writeBatch`): nothing was committed, so nothing folds twice. A span the
 * database refuses is dropped alone; every drop is counted on the stream's
 * activity row and logged.
 */

import {
  DEFAULT_TRACE_STREAM_CONFIG,
  TRACESTREAM_ACTIVITY,
  type TraceStreamConfig,
} from "@checkstack/tracestream-common";
import { countLabel } from "@checkstack/common";
import type { NormalizedSpan } from "@checkstack/telemetry-common";
import type { Logger } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import {
  IngestBuffer,
  RateLimiter,
  createFlushLoop,
  writeBatch,
} from "@checkstack/ingest-utils";
import type { Storage } from "../storage";
import type { ImportantEventRecorder } from "../events/recorder";
import type { OnIngestFlush } from "../health/setup";
import { prepareSpan, type PreparedSpan } from "./prepare";
import {
  capStreamSpans,
  buildSpanInserts,
  foldAggregates,
  foldOverCap,
  keepPersistedSpans,
  uniqueUnstored,
} from "./fold";
import { createErrorSpikeDetector } from "./error-spike";

export const DEFAULT_FLUSH_INTERVAL_MS = 500;
export const DEFAULT_FLUSH_SIZE_THRESHOLD = 1000;
const ACTIVITY_DEBOUNCE_MS = 2000;
/** At most one important event of a given cap/limit kind per stream per window. */
const EVENT_DEDUP_MS = 10 * 60_000;

/** A buffered span tagged with its owning stream (the buffer's item type). */
interface BufferedSpan {
  streamId: string;
  prepared: PreparedSpan;
}

export interface IngestResult {
  accepted: number;
  rejectedRateLimit: number;
  rejectedBuffer: number;
  retryAfterSeconds: number;
}

export interface IngestPipeline {
  /** Admit decoded spans for a stream (rate-limit + prepare + buffer). */
  ingest(input: {
    streamId: string;
    spans: NormalizedSpan[];
    config: TraceStreamConfig;
    now?: Date;
  }): IngestResult;
  /** Run one flush cycle now (also used by the size trigger + timer). */
  flushNow(): Promise<void>;
  /** Flush everything still buffered (shutdown). */
  drain(): Promise<void>;
  /** Start the periodic flush timer. */
  start(): void;
  /** Stop the timer (test cleanup / shutdown). */
  stop(): void;
}

/** Per-stream pod-local bookkeeping: activity debounce + per-kind event dedup. */
interface StreamState {
  lastActivityBroadcastMs: number;
  pendingSpansDelta: number;
  lastEventMs: Record<string, number>;
}

export function createIngestPipeline({
  storage,
  recorder,
  signalService,
  logger,
  onIngestFlush = () => {},
  now = () => new Date(),
  flushIntervalMs = DEFAULT_FLUSH_INTERVAL_MS,
  flushSizeThreshold = DEFAULT_FLUSH_SIZE_THRESHOLD,
  bufferCap,
  bufferByteCap,
  retryDelaysMs,
}: {
  storage: Storage;
  recorder: ImportantEventRecorder;
  signalService: SignalService;
  logger: Logger;
  /**
   * Post-commit health fast-path hook (fires a debounced re-evaluation on an
   * error burst). Synchronous by contract - never awaited in a way that blocks
   * the flush loop. Defaults to a no-op (tests / no health integration).
   */
  onIngestFlush?: OnIngestFlush;
  now?: () => Date;
  flushIntervalMs?: number;
  flushSizeThreshold?: number;
  bufferCap?: number;
  bufferByteCap?: number;
  /** Waits between attempts of a failed write (tests shorten them). */
  retryDelaysMs?: readonly number[];
}): IngestPipeline {
  const buffer = new IngestBuffer<BufferedSpan>({
    estimateBytes: (item) => item.prepared.estimatedBytes,
    ...(bufferCap === undefined ? {} : { globalCap: bufferCap }),
    ...(bufferByteCap === undefined ? {} : { byteCap: bufferByteCap }),
  });
  const rateLimiter = new RateLimiter();
  const streamConfigs = new Map<string, TraceStreamConfig>();
  const state = new Map<string, StreamState>();
  // Pod-local error-spike detector (holds the per-stream dedupe-skip horizon).
  const errorSpikeDetector = createErrorSpikeDetector({ storage });

  const loop = createFlushLoop({
    runCycle,
    hasPending: () => buffer.size > 0,
    intervalMs: flushIntervalMs,
    onError: (error) =>
      logger.error(`tracestream: a flush cycle failed: ${String(error)}`),
  });

  function stateFor(streamId: string): StreamState {
    let s = state.get(streamId);
    if (!s) {
      s = {
        lastActivityBroadcastMs: 0,
        pendingSpansDelta: 0,
        lastEventMs: {},
      };
      state.set(streamId, s);
    }
    return s;
  }

  function ingest({
    streamId,
    spans,
    config,
    now: at = now(),
  }: Parameters<IngestPipeline["ingest"]>[0]): IngestResult {
    streamConfigs.set(streamId, config);
    if (spans.length === 0) {
      return { accepted: 0, rejectedRateLimit: 0, rejectedBuffer: 0, retryAfterSeconds: 0 };
    }

    const limit = rateLimiter.admit({
      key: streamId,
      count: spans.length,
      limitPerMinute: config.softRateLimitPerMinute,
      now: at,
    });
    const admitted = limit.allowed === spans.length ? spans : spans.slice(0, limit.allowed);

    // Prepare (clamp + byte-cap) each admitted span, counting how many had their
    // attribute payloads dropped to honor `maxSpanBytes`.
    let payloadDropped = 0;
    const items: BufferedSpan[] = admitted.map((span) => {
      const result = prepareSpan({ span, observedAt: at, maxSpanBytes: config.maxSpanBytes });
      if (result.payloadDropped) payloadDropped += 1;
      return { streamId, prepared: result.prepared };
    });
    const push = buffer.push({ key: streamId, items });

    // A rate-limit rejection is surfaced to the viewer timeline (deduped),
    // even when nothing buffered - so a fully-throttled stream still records it.
    if (limit.rejected > 0) {
      void maybeRecordEvent({
        streamId,
        at,
        type: "rate_limited",
        title: `Limit of ${config.softRateLimitPerMinute} steps per minute reached`,
        detail: { limitPerMinute: config.softRateLimitPerMinute, droppedSpans: limit.rejected },
      });
    }

    // Byte-cap drops surface the same way (deduped per stream/window), so an
    // operator sees payloads being shed and can raise `maxSpanBytes`.
    if (payloadDropped > 0) {
      void maybeRecordEvent({
        streamId,
        at,
        type: "span_bytes_exceeded",
        title: `Details of steps larger than ${config.maxSpanBytes} bytes were not stored`,
        detail: { maxSpanBytes: config.maxSpanBytes, droppedPayloads: payloadDropped },
      });
    }

    if (buffer.size >= flushSizeThreshold) void loop.flushNow();

    return {
      accepted: push.accepted,
      rejectedRateLimit: limit.rejected,
      rejectedBuffer: push.rejected,
      retryAfterSeconds: limit.retryAfterSeconds,
    };
  }

  async function runCycle(): Promise<void> {
    const drained = buffer.drain();
    for (const [streamId, items] of drained) {
      await flushStream(streamId, items);
    }
  }

  async function flushStream(streamId: string, items: BufferedSpan[]): Promise<void> {
    if (items.length === 0) return;
    const flushAt = now();
    const s = stateFor(streamId);
    const config = streamConfigs.get(streamId) ?? DEFAULT_TRACE_STREAM_CONFIG;

    /** Write some of the batch in ONE transaction and report what was stored. */
    const write = (spans: PreparedSpan[]) =>
      storage.withFlushTransaction(async (ports) => {
        // A stream deleted meanwhile (also from another pod) takes the batch
        // with it.
        if (!(await ports.streams.lock({ id: streamId }))) {
          return {
            agg: foldAggregates({ streamId, spans: [], receivedAt: flushAt }),
            drops: {
              droppedServices: new Set<string>(),
              droppedOperations: new Map<string, Set<string>>(),
            },
            spanCapDropped: 0,
            countedSpans: 0,
          };
        }
        const stored = await ports.summaries.storedTraces({
          streamId,
          traceIds: [...new Set(spans.map((span) => span.traceId))],
        });
        const { kept, overflow } = capStreamSpans({
          spans,
          maxSpansPerTrace: config.maxSpansPerTrace,
          stored,
        });
        const insertedKeys = await ports.spans.insertSpans({
          spans: buildSpanInserts({ streamId, spans: kept }),
        });
        // Fold only spans that are new, so a duplicate never inflates a trace's
        // span count or a latency bucket. Spans past the cap are not stored, but
        // count like the others: a failure among them is still a failure.
        const persisted = keepPersistedSpans({ spans: kept, insertedKeys });
        const unstored = uniqueUnstored({
          spans: overflow,
          storedKeys:
            overflow.length === 0
              ? []
              : await ports.spans.listStoredKeys({ streamId, keys: overflow }),
        });
        const agg = foldAggregates({
          streamId,
          spans: [...persisted, ...unstored],
          receivedAt: flushAt,
        });
        await ports.summaries.upsertFromFlush({ summaries: agg.summaries });
        // The catalog first: its caps decide which names get buckets.
        const drops = await ports.serviceOps.touch({
          streamId,
          entries: agg.catalogTouches,
          serviceCap: config.serviceCap,
          operationCapPerService: config.operationCapPerService,
        });
        await ports.opBuckets.foldSpans({
          folds: foldOverCap({ buckets: agg.buckets, drops }),
        });
        await ports.activity.touch({
          streamId,
          receivedAt: flushAt,
          received: spans.length,
          droppedSpans: unstored.length,
        });
        return {
          agg,
          drops,
          spanCapDropped: unstored.length,
          countedSpans: persisted.length + unstored.length,
        };
      });

    const { written, dropped, error } = await writeBatch({
      items: items.map((item) => item.prepared),
      write,
      retryDelaysMs,
    });
    if (dropped.length > 0) {
      logger.error(
        `tracestream: flush write failed for ${streamId}, dropping ${countLabel({ count: dropped.length, singular: "span" })}: ${String(error)}`,
      );
      await countDroppedBatch(streamId, flushAt, dropped.length);
    }
    if (written.length === 0) return;

    let spanCapDropped = 0;
    let droppedServices = 0;
    let droppedOperations = 0;
    let countedSpanCount = 0;
    let errorSpanCount = 0;
    // The freshest minute bucket this flush committed error spans into (a span
    // bucketStart, NOT the wall clock): the spike detector evaluates that minute,
    // so export lag / boundary-straddling bursts are not missed.
    let errorMinuteStart: Date | null = null;
    for (const part of written) {
      spanCapDropped += part.spanCapDropped;
      countedSpanCount += part.countedSpans;
      droppedServices += part.drops.droppedServices.size;
      for (const names of part.drops.droppedOperations.values()) {
        droppedOperations += names.size;
      }
      for (const summary of part.agg.summaries) {
        errorSpanCount += summary.errorSpanCount;
      }
      for (const { errorCount, bucketStart } of part.agg.buckets) {
        if (
          errorCount > 0 &&
          (errorMinuteStart === null ||
            bucketStart > errorMinuteStart)
        ) {
          errorMinuteStart = bucketStart;
        }
      }
    }

    await recordCapEvents({
      streamId,
      flushAt,
      spanCapDropped,
      config,
      droppedServices,
      droppedOperations,
    });

    // POST-COMMIT error handling (reads run outside the write transaction). Only
    // when the flush committed error spans into a labeled op bucket - a non-error
    // flush (or one whose errors were all unlabeled, so no op bucket) does zero
    // extra work here.
    if (errorSpanCount > 0 && errorMinuteStart !== null) {
      await recordErrorSpike(streamId, errorMinuteStart, flushAt);
    }

    // Health fast-path: fire the debounced re-evaluation hook (it gates on
    // errorSpanCount > 0 internally and returns synchronously - the detached
    // fan-out never blocks the flush loop). AWAITED so an async implementation's
    // rejection is caught here, never escaping as an unhandled rejection.
    try {
      await onIngestFlush({ streamId, errorSpanCount });
    } catch (error) {
      logger.warn(
        `tracestream: onIngestFlush hook failed for ${streamId}: ${String(error)}`,
      );
    }

    maybeBroadcastActivity(streamId, s, flushAt, countedSpanCount);
  }

  /**
   * Detect + record an error-spike important event post-commit (deduped one per
   * stream per 10 min via the shared table; the pod-local detector further skips
   * the read while suppressed). Best-effort: a read/record failure is logged,
   * never propagated to the flush.
   */
  async function recordErrorSpike(
    streamId: string,
    minuteStart: Date,
    flushAt: Date,
  ): Promise<void> {
    try {
      const event = await errorSpikeDetector.detect({
        streamId,
        now: flushAt,
        minuteStart,
      });
      if (event) await recorder.record(event);
    } catch (error) {
      logger.warn(
        `tracestream: error-spike detection failed for ${streamId}: ${String(error)}`,
      );
    }
  }

  /**
   * Record a fully-dropped flush on the stream's activity row (best-effort): the
   * spans WERE received, so `receivedAt`/rate advance, and `droppedSpans` counts
   * the loss for the overview. A failure here is only logged.
   */
  async function countDroppedBatch(
    streamId: string,
    flushAt: Date,
    droppedSpans: number,
  ): Promise<void> {
    try {
      await storage.activity.touch({
        streamId,
        receivedAt: flushAt,
        received: droppedSpans,
        droppedSpans,
      });
    } catch (error) {
      logger.warn(
        `tracestream: failed to record dropped-flush activity for ${streamId}: ${String(error)}`,
      );
    }
  }

  async function recordCapEvents({
    streamId,
    flushAt,
    spanCapDropped,
    config,
    droppedServices,
    droppedOperations,
  }: {
    streamId: string;
    flushAt: Date;
    spanCapDropped: number;
    config: TraceStreamConfig;
    droppedServices: number;
    droppedOperations: number;
  }): Promise<void> {
    if (spanCapDropped > 0) {
      await maybeRecordEvent({
        streamId,
        at: flushAt,
        type: "span_cap_exceeded",
        title: `Limit of ${config.maxSpansPerTrace} steps per trace reached`,
        detail: { maxSpansPerTrace: config.maxSpansPerTrace, droppedSpans: spanCapDropped },
      });
    }
    if (droppedServices > 0) {
      await maybeRecordEvent({
        streamId,
        at: flushAt,
        type: "service_cap_exceeded",
        title: `Limit of ${config.serviceCap} services reached`,
        detail: { serviceCap: config.serviceCap, droppedServices },
      });
    }
    if (droppedOperations > 0) {
      await maybeRecordEvent({
        streamId,
        at: flushAt,
        type: "operation_cap_exceeded",
        title: `Limit of ${config.operationCapPerService} operations per service reached`,
        detail: { operationCapPerService: config.operationCapPerService, droppedOperations },
      });
    }
  }

  /** Record an important event at most once per stream per {@link EVENT_DEDUP_MS} per type. */
  async function maybeRecordEvent({
    streamId,
    at,
    type,
    title,
    detail,
  }: {
    streamId: string;
    at: Date;
    type:
      | "rate_limited"
      | "span_bytes_exceeded"
      | "span_cap_exceeded"
      | "service_cap_exceeded"
      | "operation_cap_exceeded";
    title: string;
    detail: Record<string, unknown>;
  }): Promise<void> {
    const s = stateFor(streamId);
    const nowMs = at.getTime();
    if (nowMs - (s.lastEventMs[type] ?? 0) < EVENT_DEDUP_MS) return;
    s.lastEventMs[type] = nowMs;
    try {
      await recorder.record({ streamId, ts: at, type, title, detail });
    } catch (error) {
      logger.warn(`tracestream: failed to record ${type} event for ${streamId}: ${String(error)}`);
    }
  }

  function maybeBroadcastActivity(
    streamId: string,
    s: StreamState,
    flushAt: Date,
    delta: number,
  ): void {
    s.pendingSpansDelta += delta;
    const nowMs = flushAt.getTime();
    if (nowMs - s.lastActivityBroadcastMs < ACTIVITY_DEBOUNCE_MS) return;
    const spansDelta = s.pendingSpansDelta;
    s.lastActivityBroadcastMs = nowMs;
    s.pendingSpansDelta = 0;
    void signalService
      .broadcast({
        signal: TRACESTREAM_ACTIVITY,
        payload: { streamId, spansDelta },
      })
      .catch((error: unknown) =>
        logger.warn(
          `tracestream: activity broadcast failed for ${streamId}: ${String(error)}`,
        ),
      );
  }

  return {
    ingest,
    flushNow: loop.flushNow,
    drain: loop.drain,
    start: loop.start,
    stop: loop.stop,
  };
}
