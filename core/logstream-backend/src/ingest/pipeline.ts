/**
 * The per-pod ingest pipeline: admit -> buffer -> flush. Endpoints call
 * {@link IngestPipeline.ingest} with already-normalized lines; a 500ms timer (or
 * a >=1000-line buffer) drives {@link IngestPipeline.flushNow}, which flushes
 * each stream in one transaction and fans out the post-commit effects
 * (important events, the health fast-path hook, and a debounced activity
 * signal).
 *
 * STATE & SCALE: the buffer, sampler, rate limiter and counters are all
 * pod-local and short-lived - a write buffer and bookkeeping, never a queryable
 * source of truth. Each pod flushes its own intake to the shared database; a
 * read of durable state (buckets/events) is identical on every pod. See
 * buffer.ts and state-and-scale.md.
 */

import {
  DEFAULT_LOG_STREAM_CONFIG,
  LOGSTREAM_ACTIVITY,
  worstBand as worseOf,
  type IngestedLine,
  type LogStreamConfig,
  type RecordImportantEventInput,
  type SeverityBand,
} from "@checkstack/logstream-common";
import { countLabel, type Logger } from "@checkstack/common";
import {
  withScopedTransaction,
  type SafeDatabase,
} from "@checkstack/backend-api";
import type { SignalService } from "@checkstack/signal-common";
import * as schema from "../schema";
import type { Storage } from "../storage";
import type { DrainEngine } from "../drain/engine";
import type { ImportantEventRecorder } from "../events/recorder";
import type { OnIngestFlush } from "../health/setup";
import type { LogDeriveTap } from "./derive-tap";
import {
  createFlushLoop,
  storableRecord,
  storableText,
  writeBatch,
} from "@checkstack/ingest-utils";
import { IngestBuffer } from "./buffer";
import { RateLimiter } from "./rate-limit";
import { IngestCountersRegistry, ingestCounters } from "./counters";
import { writeFlush, detectSpike, flushParts, type FlushPlan } from "./flush";
import {
  createInProcessFlushExecutor,
  type FlushExecutor,
} from "./flush-executor";

export const DEFAULT_FLUSH_INTERVAL_MS = 500;
export const DEFAULT_FLUSH_SIZE_THRESHOLD = 1000;
const ACTIVITY_DEBOUNCE_MS = 2000;
const DEFAULT_RETRY_BACKOFF_MS = 100;
/** How often (per stream) to re-resolve the healthcheck-referenced protected set. */
const PROTECTED_REFRESH_INTERVAL_MS = 60_000;
const SLOW_EXTRACTION_WARN_INTERVAL_MS = 60_000;

/**
 * Resolve the pattern ids a stream's healthcheck collectors reference, so the
 * drain engine can pin them as protected (never re-mined under a fresh id).
 * Supplied by the health integration; absent on pods without it (protection then
 * relies on `origin: 'user'` alone).
 */
export type GetReferencedPatternIds = (
  streamId: string,
) => Promise<readonly string[]>;

export interface IngestResult {
  accepted: number;
  rejectedRateLimit: number;
  rejectedBuffer: number;
  retryAfterSeconds: number;
}

export interface IngestPipeline {
  /** Admit normalized lines for a stream (rate-limit + buffer). */
  ingest(input: {
    streamId: string;
    lines: IngestedLine[];
    config: LogStreamConfig;
    /**
     * The push SOURCE id the request authenticated as, when it came through a
     * push token (the OTLP/native endpoints, a satellite-forwarded batch). When
     * present AND lines are accepted, `recordPushSeen` stamps the source's
     * activity. Absent for the telemetry SINK path (routed by binding, not a
     * push token).
     */
    tokenId?: string;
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

interface ActivityState {
  lastBroadcast: number;
  linesDelta: number;
  worst: SeverityBand;
}

/** A line the database can store, whatever its sender put into the texts. */
function storableLine(line: IngestedLine): IngestedLine {
  return {
    ...line,
    body: storableText(line.body),
    severityText:
      line.severityText === undefined ? undefined : storableText(line.severityText),
    attributes: line.attributes ? storableRecord(line.attributes) : undefined,
    resource: line.resource ? storableRecord(line.resource) : undefined,
    traceId: line.traceId === undefined ? undefined : storableText(line.traceId),
    spanId: line.spanId === undefined ? undefined : storableText(line.spanId),
  };
}

export function createIngestPipeline({
  db,
  storage,
  drain,
  executor: providedExecutor,
  recorder,
  signalService,
  logger,
  onIngestFlush,
  onDeriveFlush,
  getReferencedPatternIds,
  recordPushSeen,
  counters = ingestCounters,
  now = () => new Date(),
  rng,
  bufferCap,
  bufferByteCap,
  flushIntervalMs = DEFAULT_FLUSH_INTERVAL_MS,
  flushSizeThreshold = DEFAULT_FLUSH_SIZE_THRESHOLD,
  retryBackoffMs = DEFAULT_RETRY_BACKOFF_MS,
}: {
  db: SafeDatabase<typeof schema>;
  storage: Storage;
  /**
   * The main-thread Drain engine. Used to build the default in-process
   * {@link FlushExecutor} when `executor` is not supplied (the unit-test and
   * workers-disabled path). Ignored when an `executor` is passed.
   */
  drain: DrainEngine;
  /**
   * Pre-built flush executor (the worker pool in production when
   * `CHECKSTACK_LOGSTREAM_INGEST_WORKERS` selects it). When omitted, an
   * in-process executor is built from `drain`, reproducing the pre-Phase-D
   * behavior exactly. The pipeline never stops a provided executor - its owner
   * (the ingest teardown) does.
   */
  executor?: FlushExecutor;
  recorder: ImportantEventRecorder;
  signalService: SignalService;
  logger: Logger;
  onIngestFlush: OnIngestFlush;
  /**
   * Optional post-commit derive tap: handed the stream's flushed lines AFTER the
   * write commits, to feed the telemetry platform's derive dispatcher
   * (log-to-metric / log-to-trace). Best-effort, error-isolated AND detached
   * (fired without await) - a slow or failing deriver never slows or breaks the
   * flush. Absent (no-op) on deployments without the telemetry plugin.
   */
  onDeriveFlush?: LogDeriveTap["onDeriveFlush"];
  /** Optional protected-set resolver; refreshed per stream on the flush cycle. */
  getReferencedPatternIds?: GetReferencedPatternIds;
  /**
   * Stamp push-source activity (`lastRunAt`) when a push-authenticated request
   * is admitted (lines accepted). Fire-and-forget; the platform throttles the
   * underlying write. Absent on paths without the telemetry verifier (unit
   * tests, the sink path).
   */
  recordPushSeen?: (sourceId: string) => void;
  counters?: IngestCountersRegistry;
  now?: () => Date;
  rng?: () => number;
  bufferCap?: number;
  bufferByteCap?: number;
  flushIntervalMs?: number;
  flushSizeThreshold?: number;
  retryBackoffMs?: number;
}): IngestPipeline {
  const buffer = new IngestBuffer(bufferCap, bufferByteCap);
  const executor =
    providedExecutor ?? createInProcessFlushExecutor({ drain, logger, rng });
  const rateLimiter = new RateLimiter();
  const streamConfigs = new Map<string, LogStreamConfig>();
  const activity = new Map<string, ActivityState>();
  const slowExtractionWarnedAt = new Map<string, number>();
  // Per-stream protected-set refresh bookkeeping. `lastAttemptMs` bounds the
  // resolver call to once per interval; `lastIds` is the most recent resolved
  // set (retained so an executor reset can re-push it WITHOUT re-resolving);
  // `appliedKey` is `<epoch>|<ids>` for the set last pushed, so an unchanged
  // set AND an unchanged epoch skip the drain call.
  const protectedState = new Map<
    string,
    {
      lastAttemptMs: number;
      appliedKey: string | null;
      lastIds: readonly string[] | null;
    }
  >();

  // The timer + single-inflight flush skeleton is the shared ingest-utils
  // mechanism; this pipeline keeps its drain/worker-specific runCycle on top.
  const loop = createFlushLoop({
    runCycle,
    hasPending: () => buffer.size > 0,
    intervalMs: flushIntervalMs,
  });

  function ingest({
    streamId,
    lines,
    config,
    tokenId,
    now: at = now(),
  }: Parameters<IngestPipeline["ingest"]>[0]): IngestResult {
    streamConfigs.set(streamId, config);

    const limit = rateLimiter.admit({
      key: streamId,
      count: lines.length,
      limitPerMinute: config.softRateLimitPerMinute,
      now: at,
    });
    const admitted = limit.allowed === lines.length ? lines : lines.slice(0, limit.allowed);
    // Every source ends up here, so this is where texts become storable.
    const push = buffer.push({
      streamId,
      lines: admitted.map((line) => storableLine(line)),
    });

    counters.addReceived(streamId, push.accepted);
    const dropped = limit.rejected + push.rejected;
    if (dropped > 0) counters.addDropped(streamId, dropped);
    // Stamp push-source activity on admit (accepted > 0). The platform throttles
    // the write; sink writes carry no tokenId, so they never stamp here.
    if (recordPushSeen && tokenId && push.accepted > 0) recordPushSeen(tokenId);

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
    for (const [streamId, lines] of drained) {
      await flushStream(streamId, lines);
    }
  }

  /** Say (at most once a minute per stream) that its trace-id pattern is too slow. */
  function warnSlowExtraction({
    streamId,
    lines,
    at,
  }: {
    streamId: string;
    lines: number;
    at: Date;
  }): void {
    if (lines === 0) return;
    const last = slowExtractionWarnedAt.get(streamId);
    if (last !== undefined && at.getTime() - last < SLOW_EXTRACTION_WARN_INTERVAL_MS) return;
    slowExtractionWarnedAt.set(streamId, at.getTime());
    logger.warn(
      `logstream: the trace id pattern of stream ${streamId} is too slow; ${countLabel({ count: lines, singular: "line was", plural: "lines were" })} stored without an extracted id. Make the pattern more specific.`,
    );
  }

  async function flushStream(
    streamId: string,
    lines: IngestedLine[],
  ): Promise<void> {
    const startMs = performance.now();
    const flushAt = now();
    const config = streamConfigs.get(streamId) ?? DEFAULT_LOG_STREAM_CONFIG;

    // Refresh the healthcheck-referenced protected set for this stream (at most
    // once per 60s, cheap set-compare) so a still-referenced but quiet pattern
    // is never re-mined under a fresh id. Never breaks the flush. The executor
    // proxies this to wherever the Drain tree lives (in-process or worker).
    await refreshProtectedPatterns(streamId, flushAt);

    let plan: FlushPlan;
    try {
      // The executor owns hydration + classify + fold + sample; it runs inline
      // in-process, or in the stream's owning worker when the pool is enabled.
      plan = await executor.prepare({
        streamId,
        lines,
        config,
        now: flushAt,
      });
    } catch (error) {
      logger.error(
        `logstream: prepareFlush failed for ${streamId}, dropping ${countLabel({ count: lines.length, singular: "line" })}: ${String(error)}`,
      );
      counters.addDropped(streamId, lines.length);
      return;
    }

    const parts = flushParts(plan);
    const { dropped, error } = await writeBatch({
      items: parts,
      retryDelaysMs: [retryBackoffMs],
      write: (some) =>
        withScopedTransaction({
          db,
          run: (tx) =>
            writeFlush({ tx, plan, parts: some, storage, now: flushAt }),
        }),
    });
    if (dropped.length > 0) {
      const countsLost = dropped.some((part) => part.kind === "counts");
      const lost = countsLost
        ? plan.linesClassified
        : dropped.filter((part) => part.kind === "event").length;
      logger.error(
        `logstream: flush write failed for ${streamId}, dropping ${countLabel({ count: lost, singular: "line" })}: ${String(error)}`,
      );
      counters.addDropped(streamId, lost);
      if (countsLost) return;
    }

    counters.recordFlush(streamId, performance.now() - startMs);
    if (plan.droppedByCap > 0) counters.addDropped(streamId, plan.droppedByCap);
    warnSlowExtraction({ streamId, lines: plan.linesOverExtractionBudget, at: flushAt });

    // Spike detection reads run AFTER the write commits, in their own read
    // transaction, so their SELECTs never lengthen the write's lock hold.
    const spikeEvents = await detectSpikePostCommit(plan, flushAt);

    for (const event of [...plan.newPatternEvents, ...spikeEvents]) {
      try {
        await recorder.record(event);
      } catch (error) {
        logger.warn(`logstream: failed to record important event: ${String(error)}`);
      }
    }

    try {
      await onIngestFlush({
        streamId,
        // Alerting view: a flush whose only error lines belong to muted
        // patterns must not trigger a fast-path evaluation.
        worstBand: plan.alertWorstBand,
        errorDelta: plan.errorDelta,
      });
    } catch (error) {
      logger.warn(`logstream: onIngestFlush hook failed: ${String(error)}`);
    }

    // Feed the derive dispatcher the flushed lines POST-COMMIT (all lines admitted
    // into this flush, so storage sampling never biases a derived metric).
    // DETACHED: we deliberately do NOT await the dispatch, so a slow or stuck
    // deriver can never lengthen this flush cycle. Still fully error-isolated - a
    // deriver failure is caught here (and recorded on the derive instance), so it
    // can never break or slow this stream's ingest.
    if (onDeriveFlush) {
      void onDeriveFlush({ streamId, lines }).catch((error: unknown) => {
        logger.warn(`logstream: derive tap failed: ${String(error)}`);
      });
    }

    maybeBroadcastActivity(streamId, plan.linesClassified, plan.worstBand, flushAt);
  }

  /**
   * Re-resolve and push a stream's healthcheck-referenced protected set to the
   * executor's Drain tree. The resolver (a DB read) is throttled to once per
   * {@link PROTECTED_REFRESH_INTERVAL_MS} per stream, but the PUSH decision also
   * keys on the executor's protection epoch: when the tree hosting this stream is
   * reset (a worker respawn, or a dead worker's streams handed to the in-process
   * fallback) the epoch changes and we re-push the last-known set on the NEXT
   * flush - without waiting for the resolver cadence - so a fresh, empty tree
   * cannot silently drop a still-referenced mined pattern's protection. Runs on
   * the flush cycle (right after hydration) and MUST NOT break the flush: any
   * resolver failure is logged and swallowed. A no-op without a resolver.
   */
  async function refreshProtectedPatterns(streamId: string, at: Date): Promise<void> {
    if (!getReferencedPatternIds) return;
    const epoch = executor.protectionEpoch({ streamId });
    let state = protectedState.get(streamId);

    const dueToResolve =
      !state ||
      at.getTime() - state.lastAttemptMs >= PROTECTED_REFRESH_INTERVAL_MS;

    if (dueToResolve) {
      // Record the attempt up front (a new state object we then fill in) so a
      // slow/failing resolver cannot be retried on every flush; the cadence
      // holds regardless of outcome.
      state = {
        lastAttemptMs: at.getTime(),
        appliedKey: state?.appliedKey ?? null,
        lastIds: state?.lastIds ?? null,
      };
      protectedState.set(streamId, state);
      try {
        const ids = await getReferencedPatternIds(streamId);
        state.lastIds = [...new Set(ids)].toSorted();
      } catch (error) {
        logger.warn(
          `logstream: protected-pattern refresh failed for ${streamId}: ${String(error)}`,
        );
        // Keep the previous lastIds; the epoch check below may still need to
        // re-push it to a freshly reset tree.
      }
    }

    // Push when the (epoch, ids) pair differs from what we last pushed. This
    // covers BOTH a changed referenced set (resolved above) and an executor
    // reset (epoch bumped) that must re-push the unchanged set. Nothing to push
    // until the resolver has succeeded at least once.
    if (!state || state.lastIds === null) return;
    const key = `${epoch}|${state.lastIds.join(",")}`;
    if (key === state.appliedKey) return;
    executor.setProtectedPatterns({ streamId, patternIds: state.lastIds });
    state.appliedKey = key;
  }

  async function detectSpikePostCommit(
    plan: FlushPlan,
    flushAt: Date,
  ): Promise<RecordImportantEventInput[]> {
    if (plan.errorDelta === 0 || plan.affectedErrorMinutes.length === 0) {
      return [];
    }
    try {
      const spike = await withScopedTransaction({
        db,
        run: (tx) => detectSpike({ runner: tx, plan, storage, now: flushAt }),
      });
      return spike ? [spike] : [];
    } catch (error) {
      logger.warn(
        `logstream: spike detection failed for ${plan.streamId}: ${String(error)}`,
      );
      return [];
    }
  }

  function maybeBroadcastActivity(
    streamId: string,
    linesDelta: number,
    worst: SeverityBand,
    at: Date,
  ): void {
    const state =
      activity.get(streamId) ??
      ({ lastBroadcast: 0, linesDelta: 0, worst: "trace" } as ActivityState);
    state.linesDelta += linesDelta;
    state.worst = worseOf({ a: state.worst, b: worst });
    activity.set(streamId, state);

    const atMs = at.getTime();
    if (atMs - state.lastBroadcast < ACTIVITY_DEBOUNCE_MS) return;

    const payload = {
      streamId,
      linesDelta: state.linesDelta,
      worstBand: state.worst,
    };
    state.lastBroadcast = atMs;
    state.linesDelta = 0;
    state.worst = "trace";
    void signalService
      .broadcast({ signal: LOGSTREAM_ACTIVITY, payload })
      .catch((error: unknown) =>
        logger.warn(`logstream: activity broadcast failed: ${String(error)}`),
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
