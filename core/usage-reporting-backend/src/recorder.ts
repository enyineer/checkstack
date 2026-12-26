import {
  levelIncludes,
  type RecordClientErrorsInput,
  type RecordUiEventsInput,
  type UsageReportingLevel,
} from "@checkstack/usage-reporting-common";
import {
  DROPPED_KEY,
  encodeFeatureKey,
  encodeNavKey,
  encodeRouteKey,
  LEGACY_REDIRECT_KEY,
  NOT_FOUND_KEY,
} from "./counter-keys";
import { sanitizeFingerprint, type ErrorFingerprintInput } from "./fingerprint";
import {
  createFirstPartyMatcher,
  isCountableRouteId,
  NO_FIRST_PARTY,
  type FirstPartyMatcher,
} from "./first-party";
import type { StoredError } from "./report-builder";
import type { UsageStore } from "./store";

/** UTC calendar day, `YYYY-MM-DD`. */
export function utcDay({ date }: { date: Date }): string {
  return date.toISOString().slice(0, 10);
}

/** Distinct keys buffered between flushes; beyond this new keys are dropped. */
const MAX_BUFFERED_KEYS = 2000;
/** How long the first-party plugin set is reused before it is read again. */
const FIRST_PARTY_REFRESH_MS = 5 * 60_000;

export interface UsageRecorder {
  /** Count a feature event. Synchronous, cheap; a no-op unless level >= usage. */
  recordFeature(props: { key: string; by: number }): void;
  /** Count browser page-view events. Returns whether they were accepted. */
  recordUiEvents(props: { events: RecordUiEventsInput }): boolean;
  /** Count frontend error fingerprints. Returns whether they were accepted. */
  recordClientErrors(props: { errors: RecordClientErrorsInput["errors"] }): boolean;
  /** Count a backend error fingerprint. Never throws. */
  recordBackendError(props: { fingerprint: ErrorFingerprintInput }): void;
  /** Tell the recorder the effective level right now (e.g. after setLevel). */
  setLevel(props: { level: UsageReportingLevel }): void;
  /** Re-read the level from the source of truth, then write the buffers. */
  flush(): Promise<void>;
  /** Start the periodic flush; returns a stop function. */
  start(): () => void;
}

/**
 * Buffers increments in memory for a few seconds and upserts them into
 * Postgres in one batch, so recording is cheap on the request path and every
 * pod writes the same shared rows.
 *
 * The buffer is write-behind, NOT a source of truth: it only ever holds
 * not-yet-flushed increments (losing a few seconds of anonymous counters on a
 * crash is acceptable). The consent level is re-read from the shared state
 * every flush, so after an opt-out every pod stops collecting within one
 * interval and anything buffered above the level is discarded rather than
 * written.
 */
export function createUsageRecorder({
  store,
  readLevel,
  readFirstPartyPluginIds = async () => [],
  now = () => new Date(),
  flushIntervalMs = 10_000,
  onError,
}: {
  store: UsageStore;
  /** The effective level from the shared state + environment. */
  readLevel: () => Promise<UsageReportingLevel>;
  /**
   * Ids of the first-party plugins. Browser-fed route ids and error plugin ids
   * are checked against this before they are buffered; until it has been read
   * (and if it cannot be) nothing third-party can get through.
   */
  readFirstPartyPluginIds?: () => Promise<string[]>;
  now?: () => Date;
  flushIntervalMs?: number;
  onError?: (error: unknown) => void;
}): UsageRecorder {
  let level: UsageReportingLevel = "off";
  let counters = new Map<string, number>();
  let errors = new Map<string, StoredError>();
  /** Keys refused because the buffer was full, until the next flush counts them. */
  let bufferDropped = 0;
  let flushing: Promise<void> | undefined;
  let firstParty: FirstPartyMatcher = NO_FIRST_PARTY;
  let firstPartyReadAt = Number.NEGATIVE_INFINITY;

  const bufferCounter = ({ stored, by }: { stored: string | undefined; by: number }) => {
    if (stored === undefined || !Number.isFinite(by) || by <= 0) return;
    if (!counters.has(stored) && counters.size >= MAX_BUFFERED_KEYS) {
      bufferDropped += 1;
      return;
    }
    counters.set(stored, (counters.get(stored) ?? 0) + Math.trunc(by));
  };

  const bufferError = ({
    kind,
    fingerprint,
    count,
  }: {
    kind: StoredError["kind"];
    fingerprint: ErrorFingerprintInput;
    count: number;
  }) => {
    // Never trust the producer: reduce class and plugin id to what may be sent.
    fingerprint = sanitizeFingerprint({ fingerprint, firstParty });
    const key = [kind, fingerprint.errorClass, fingerprint.locationHash, fingerprint.pluginId].join("|");
    const existing = errors.get(key);
    if (existing) {
      existing.count += count;
      return;
    }
    if (errors.size >= MAX_BUFFERED_KEYS) {
      bufferDropped += 1;
      return;
    }
    errors.set(key, { kind, ...fingerprint, count });
  };

  const refreshFirstParty = async () => {
    const at = now().getTime();
    if (firstParty.size > 0 && at - firstPartyReadAt < FIRST_PARTY_REFRESH_MS) {
      return;
    }
    try {
      firstParty = createFirstPartyMatcher({
        pluginIds: await readFirstPartyPluginIds(),
      });
      firstPartyReadAt = at;
    } catch (error) {
      onError?.(error);
    }
  };

  const runFlush = async () => {
    try {
      level = await readLevel();
    } catch (error) {
      onError?.(error);
    }
    if (level !== "off") await refreshFirstParty();
    // Take the buffers first so increments during the write land in the next batch.
    const takenCounters = counters;
    const takenErrors = errors;
    counters = new Map();
    errors = new Map();
    let dropped = bufferDropped;
    bufferDropped = 0;

    const day = utcDay({ date: now() });
    const keepCounters = levelIncludes({ level, atLeast: "usage" });
    const keepErrors = levelIncludes({ level, atLeast: "errors" });
    try {
      if (keepCounters && takenCounters.size > 0) {
        const result = await store.incrementCounters({
          day,
          rows: [...takenCounters.entries()].map(([key, count]) => ({ key, count })),
        });
        dropped += result.dropped;
      }
      if (keepErrors && takenErrors.size > 0) {
        const result = await store.incrementErrors({
          day,
          rows: [...takenErrors.values()],
        });
        dropped += result.dropped;
      }
    } catch (error) {
      onError?.(error);
    }
    // Overflow is counted, never silent: it goes out in the report as
    // `usage.dropped`. Written last, and exempt from the per-day cap.
    if (keepCounters && dropped > 0) {
      try {
        await store.incrementCounters({
          day,
          rows: [{ key: DROPPED_KEY, count: dropped }],
        });
      } catch (error) {
        onError?.(error);
      }
    }
  };

  const recorder: UsageRecorder = {
    recordFeature({ key, by }) {
      try {
        if (!levelIncludes({ level, atLeast: "usage" })) return;
        bufferCounter({ stored: encodeFeatureKey({ key }), by });
      } catch (error) {
        onError?.(error);
      }
    },

    recordUiEvents({ events }) {
      if (!levelIncludes({ level, atLeast: "usage" })) return false;
      for (const view of events.routeViews ?? []) {
        // A route id starts with its plugin id; a third-party plugin's pages
        // are never counted by name.
        if (!isCountableRouteId({ routeId: view.routeId, firstParty })) continue;
        bufferCounter({ stored: encodeRouteKey({ routeId: view.routeId }), by: view.count });
      }
      for (const nav of events.navSources ?? []) {
        bufferCounter({ stored: encodeNavKey({ source: nav.source }), by: nav.count });
      }
      bufferCounter({ stored: LEGACY_REDIRECT_KEY, by: events.legacyRedirects ?? 0 });
      bufferCounter({ stored: NOT_FOUND_KEY, by: events.notFound ?? 0 });
      return true;
    },

    recordClientErrors({ errors: incoming }) {
      if (!levelIncludes({ level, atLeast: "errors" })) return false;
      for (const { count, ...fingerprint } of incoming) {
        bufferError({ kind: "frontend", fingerprint, count });
      }
      return true;
    },

    recordBackendError({ fingerprint }) {
      try {
        if (!levelIncludes({ level, atLeast: "errors" })) return;
        bufferError({ kind: "backend", fingerprint, count: 1 });
      } catch (error) {
        onError?.(error);
      }
    },

    setLevel({ level: next }) {
      level = next;
      // Load the first-party set now rather than at the next tick, so page
      // views arriving right after an opt-in are not dropped.
      if (next !== "off") void refreshFirstParty();
    },

    flush() {
      // Serialize flushes so two overlapping ticks never double-write a batch.
      flushing = (flushing ?? Promise.resolve()).then(runFlush, runFlush);
      return flushing;
    },

    start() {
      const timer = setInterval(() => {
        void recorder.flush();
      }, flushIntervalMs);
      timer.unref?.();
      void recorder.flush();
      return () => clearInterval(timer);
    },
  };
  return recorder;
}
