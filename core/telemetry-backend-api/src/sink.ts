import { pluginMetadata } from "@checkstack/telemetry-common";
import { createExtensionPoint, type AuthUser } from "@checkstack/backend-api";
import type {
  TelemetryRecord,
  TelemetrySignal,
} from "@checkstack/telemetry-common";

/** Result of one sink write - mirrors the plugins' push-endpoint semantics. */
export interface TelemetrySinkWriteResult {
  /** Records admitted into the owning plugin's pipeline/buffer. */
  accepted: number;
  /** Records refused (rate limit / full buffer / invalid for the stream). */
  rejected: number;
  /**
   * True when the rejection is transient (rate limit, full buffer) and the
   * caller may retry the same records later; false or absent means the records
   * are invalid for the stream and retrying cannot help.
   */
  retryable?: boolean;
  /** Short reason for the rejections, surfaced in run diagnostics. */
  reason?: string;
}

/** Identifies the writing source instance for per-source attribution. */
export interface TelemetrySourceRef {
  sourceId: string;
  sourceTypeId: string;
}

/**
 * A signal owner's sink contribution. Methods use method-shorthand signatures
 * ON PURPOSE - the registry stores them signal-erased.
 */
export interface TelemetrySinkContribution<
  S extends TelemetrySignal = TelemetrySignal,
> {
  signal: S;
  /**
   * The qualified ReBAC resource type of THIS signal's streams (e.g.
   * `logstream.stream`) - the same `qualifyResourceType({ pluginId, resource })`
   * value the owning plugin keys its stream team grants on. Used by the
   * platform's team-grant backfill/cleanup to read a bound stream's team
   * relations and mirror them onto the source.
   */
  streamResourceType: string;
  /**
   * Throw (FORBIDDEN / NOT_FOUND oRPC errors preferred) unless `user` may
   * MANAGE the stream - global manage rule OR a team grant on the instance.
   * Called by the platform on every create/update that binds the stream.
   */
  assertBindable(opts: { streamId: string; user: AuthUser }): Promise<void>;
  /**
   * Resolve display info for pickers and binding summaries, or null when the
   * stream does not exist. Must NOT leak data the caller cannot read - the
   * platform only calls it after `assertBindable` (write paths) or for
   * bindings already stored on a source the caller may read.
   */
  describeStream(opts: {
    streamId: string;
  }): Promise<{ id: string; name: string } | null>;
  /**
   * Batched variant of {@link describeStream} for LIST read paths: resolve the
   * display info for MANY streams of this signal in ONE set-based query, keyed
   * by stream id. An id whose stream does not resolve (deleted) maps to null.
   *
   * OPTIONAL: a sink that has not adopted it makes the platform fall back to
   * per-id `describeStream` (still grouped per signal), so a source list's
   * stream names resolve either way - the batch method just collapses N lookups
   * into one query.
   */
  describeStreams?(opts: {
    streamIds: string[];
  }): Promise<Record<string, { id: string; name: string } | null>>;
  /**
   * List the streams `user` may BIND (manage) for this signal, resolved AND
   * FILTERED by the owning plugin's own access rules - the platform never
   * learns what a stream is. Backs the binding editor's per-signal picker
   * (`listBindableStreams` RPC).
   *
   * OPTIONAL during rollout: a sink that has not yet implemented it yields an
   * empty picker for its signal (the platform returns `{ streams: [] }`), so
   * signal-owner plugins can adopt it in a follow-up wave without breaking
   * their typecheck.
   */
  listBindableStreams?(opts: {
    user: AuthUser;
  }): Promise<{ id: string; name: string }[]>;
  /**
   * Hand normalized records to the owning plugin's ingest pipeline. Runs on
   * machine paths (pull executors, webhook handlers) with NO user context -
   * authorization happened at bind time, exactly like a source token
   * pre-authorizes the plugins' push endpoints.
   */
  write(opts: {
    streamId: string;
    records: TelemetryRecord<S>[];
    source: TelemetrySourceRef;
    /** Platform receive time; defaults to now. Sinks clamp record ts with it. */
    now?: Date;
  }): Promise<TelemetrySinkWriteResult>;
}

/** Extension point: a signal-owning plugin contributes its sink. */
export interface TelemetrySinkExtensionPoint {
  register(contribution: TelemetrySinkContribution): void;
}

/**
 * Register the sink a signal-owning plugin uses to store ingested telemetry
 * records.
 */
export const telemetrySinkExtensionPoint =
createExtensionPoint<TelemetrySinkExtensionPoint>({
    plugin: pluginMetadata,
    id: "sink",
    contributions: { register: { ids: "given", idAt: "signal" } },
    description: "Register the sink a signal-owning plugin uses to store ingested telemetry records.",
    since: "1.0.0",
  });
