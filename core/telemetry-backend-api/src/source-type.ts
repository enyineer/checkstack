import { pluginMetadata } from "@checkstack/telemetry-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import type { RegistryDefinition, Text } from "@checkstack/common";
import type {
  PushEndpointDescriptor,
  SourceBinding,
  TelemetryRecord,
  TelemetrySignal,
} from "@checkstack/telemetry-common";
import type { TelemetrySinkWriteResult } from "./sink";

// SOURCE TYPES
// =============================================================================

/** Result of one emit: `bound` is false when the instance did not bind the
 * signal (a legal no-op - a multi-signal type may emit more than the instance
 * routes). */
export interface TelemetryEmitResult extends TelemetrySinkWriteResult {
  bound: boolean;
}

/**
 * The sink view a source implementation writes to. Bound per instance: emits
 * for signals the instance routes go to the bound stream; other signals are
 * counted and dropped. The platform wraps it with per-run counters (test
 * results, activity attribution).
 */
export interface BoundTelemetrySink {
  /** Signals this instance routes; emits for others return `bound: false`. */
  readonly boundSignals: readonly TelemetrySignal[];
  emit<S extends TelemetrySignal>(input: {
    signal: S;
    records: TelemetryRecord<S>[];
  }): Promise<TelemetryEmitResult>;
}

/** A push endpoint a source type serves, with a translatable label. */
export interface TelemetryPushEndpoint extends Omit<
  PushEndpointDescriptor,
  "label"
> {
  /** Short human label, e.g. "OTLP metrics". */
  label: Text;
}

/**
 * What a pull run may report back. Everything is optional: returning nothing is
 * a normal success. The platform already counts accepted/rejected records
 * through the bound sink; `summary` is a short human note ("polled 3 targets")
 * shown in the editor's config dry-run and logged at debug for scheduled runs.
 */
export interface TelemetryPullResult {
  summary?: string;
}

/** Context for one scheduled pull run (and for editor config dry-runs). */
export interface TelemetryPullContext<Config = unknown> {
  /** Validated against the type's `configSchema`; secrets resolved. */
  config: Config;
  sink: BoundTelemetrySink;
  /**
   * SSRF-guarded fetch: blocks link-local/metadata endpoints and, outside
   * satellite execution, private ranges per platform policy. Sources MUST use
   * this instead of global fetch for any config-derived URL.
   */
  fetch: typeof fetch;
  logger: Logger;
  /** Aborted when the run exceeds the platform's per-run timeout. */
  abortSignal: AbortSignal;
}

/** Context for one verified webhook delivery. */
export interface TelemetryWebhookContext<Config = unknown> {
  config: Config;
  sink: BoundTelemetrySink;
  logger: Logger;
}

/**
 * Describes how a vendor SIGNS a webhook payload with the instance's shared
 * webhook secret, so the platform can verify a vendor HMAC signature uniformly
 * BEFORE `webhook.handle` runs - the way GitHub, Slack and Stripe authenticate
 * their deliveries. When a webhook seam declares this, the platform verifies the
 * HMAC INSTEAD of expecting the plain secret in an Authorization / secret header.
 *
 * Real-vendor fit (validated in tests):
 * - GitHub:  `{ algorithm: "hmac-sha256", header: "x-hub-signature-256",
 *              encoding: "hex", prefix: "sha256=", basestring: "body" }`.
 * - Slack:   `{ algorithm: "hmac-sha256", header: "x-slack-signature",
 *              encoding: "hex", prefix: "v0=", basestring:
 *              "versioned-timestamp-body", timestampHeader:
 *              "x-slack-request-timestamp", toleranceSeconds: 300 }`.
 * - Stripe:  does NOT fit. Stripe packs several comma-joined `k=v` pairs into
 *   ONE `Stripe-Signature` header (`t=<ts>,v1=<hex>`), which no single-header
 *   prefix scheme can address. A Stripe source type must verify inside its own
 *   `handle()` instead of declaring a `signature` descriptor.
 */
export interface WebhookSignatureDescriptor {
  algorithm: "hmac-sha256" | "hmac-sha1";
  /** Header carrying the signature (e.g. "x-hub-signature-256"). */
  header: string;
  encoding: "hex" | "base64";
  /** Literal prefix stripped before compare (e.g. "sha256=", "v0="). */
  prefix?: string;
  /**
   * Base string the vendor signs. "body" = the raw request body (GitHub, Stripe
   * default). "versioned-timestamp-body" = `<version>:<ts>:<body>` (Slack v0
   * style; `version` is the prefix without its trailing "=").
   */
  basestring: "body" | "versioned-timestamp-body";
  /** Header carrying the unix timestamp. Required for versioned-timestamp-body. */
  timestampHeader?: string;
  /** Max allowed |now - ts| skew (replay protection). Required for versioned. */
  toleranceSeconds?: number;
}

/**
 * Context for a long-lived listener (a pod-local inbound socket - syslog, a TCP
 * collector). No `fetch`: a listener accepts inbound connections rather than
 * reaching out. `start` returns a stop function the platform calls on shutdown /
 * disable / config change.
 */
export interface TelemetryListenerContext<Config = unknown> {
  config: Config;
  sink: BoundTelemetrySink;
  logger: Logger;
}

/**
 * Context for one DERIVE invocation: a post-flush batch of the INPUT signal's
 * normalized records from the instance's configured input stream. The deriver
 * transforms them and emits DIFFERENT signals through the bound sink (its
 * instance bindings carry the OUTPUT streams). Runs best-effort AFTER the
 * input stream's own flush committed - a deriver can never fail or slow the
 * ingest path, and a failure is recorded as the instance's `lastError`.
 *
 * `records` is typed as the union of all signals' normalized records;
 * implementations narrow by their declared `fromSignal` (a type whose
 * `fromSignal` is `"logs"` only ever receives `NormalizedLogRecord`s).
 */
export interface TelemetryDeriveContext<Config = unknown> {
  config: Config;
  /** The INPUT stream the batch was flushed for. */
  streamId: string;
  /** One flushed batch of the input signal's normalized records. */
  records: readonly TelemetryRecord<TelemetrySignal>[];
  sink: BoundTelemetrySink;
  logger: Logger;
}

/**
 * A contributed source type. At least one seam (`pull`, `webhook`, `listener`,
 * `derive`) must be implemented; a type may implement several. Config schemas mark secret fields
 * with backend-api's `secret()` so the platform
 * encrypts them at rest and the editor masks them.
 *
 * The platform ALWAYS validates an instance's config with `configSchema`
 * before invoking a seam, so implementations may trust `ctx.config`'s shape.
 */
export interface TelemetrySourceTypeDefinition<
  Config = unknown,
> extends RegistryDefinition<Config> {
  /** Local id, qualified with the registering plugin id ("prometheus"). */
  id: string;
  /** Shown in the source catalog; translatable. */
  description: Text;
  /**
   * `label`, `icon` (shown in the source catalog grid) and the versioned
   * `config` come from {@link RegistryDefinition}. Stored instance configs
   * carry no version of their own (they are read as version 1 and migrated
   * forward), so the first `Versioned` of a type is always version 1.
   */
  /** Signals the type can emit; instances bind a non-empty subset. */
  signals: TelemetrySignal[];
  pull?: {
    defaultIntervalSeconds: number;
    minIntervalSeconds: number;
    /** Execute one run, writing via `ctx.sink`. Throw on transport failure. */
    execute(
      ctx: TelemetryPullContext<Config>,
    ): Promise<TelemetryPullResult | void>;
    /**
     * Optional health hook: invoked AFTER the platform records a run failure,
     * with the consecutive-failure count it just stored - on BOTH
     * core-scheduled runs and satellite-reported run results. Lets the owning
     * plugin surface source health in its own domain (e.g. metricstream
     * records a `scrape_failing` important event on the bound metrics
     * stream once the count crosses its threshold). Best-effort: a throw is
     * logged and never affects the run bookkeeping. `config` is the STORED
     * config (secret markers unresolved - do not use secret fields here).
     */
    onRunFailure?(input: {
      sourceId: string;
      sourceName: string;
      config: Config;
      error: string;
      consecutiveFailures: number;
      bindings: readonly SourceBinding[];
    }): Promise<void>;
    /**
     * Optional health hook: invoked after the FIRST successful run following
     * one or more recorded failures (not on every success). Same best-effort
     * and stored-config semantics as {@link onRunFailure}.
     */
    onRunRecovery?(input: {
      sourceId: string;
      sourceName: string;
      config: Config;
      bindings: readonly SourceBinding[];
    }): Promise<void>;
  };
  webhook?: {
    /**
     * Handle one delivery. The PLATFORM verifies the delivery before invoking
     * (the plain per-instance secret, or - when `signature` is declared - a
     * vendor HMAC signature); the handler only parses the payload and emits.
     */
    handle(
      ctx: TelemetryWebhookContext<Config>,
      request: Request,
    ): Promise<Response>;
    /**
     * When present, the platform verifies a vendor HMAC signature computed with
     * the instance's webhook secret INSTEAD of expecting the plain secret in a
     * header. See {@link WebhookSignatureDescriptor}.
     */
    signature?: WebhookSignatureDescriptor;
    /**
     * Escape hatch for vendors the declarative {@link WebhookSignatureDescriptor}
     * cannot express (Stripe's multi-value header, Ed25519 as Discord uses, a
     * JWT, a token header, HMAC-SHA512). When present it REPLACES both the plain
     * secret check and `signature`: the platform buffers the body under its
     * pre-auth cap, resolves the instance's raw webhook secret and calls this.
     * Return true to accept the delivery; false (or a throw) answers 401 and
     * `handle` is never invoked. Compare secrets in constant time.
     */
    verify?(input: {
      /** The delivery headers and URL; the body is already consumed, use `rawBody`. */
      request: Request;
      /** The instance's raw webhook secret (the verification key). */
      secret: string;
      /** The exact bytes of the delivery body, as a string. */
      rawBody: string;
    }): Promise<boolean>;
  };
  listener?: {
    /**
     * Start a long-lived listener (bind a socket, subscribe a stream) and
     * return the stop function. The platform runs ONE listener per enabled
     * instance per pod and calls the returned stop on shutdown / disable /
     * config change. Throw on a start failure (e.g. `EADDRINUSE`); the platform
     * records it as the instance's `lastError` without crashing.
     */
    start(
      ctx: TelemetryListenerContext<Config>,
    ): Promise<() => void | Promise<void>>;
  };
  derive?: {
    /**
     * The signal this type CONSUMES. `signals` (above) stays the set the type
     * EMITS - a log-to-metric deriver has `fromSignal: "logs"` and
     * `signals: ["metrics"]`.
     */
    fromSignal: TelemetrySignal;
    /**
     * Resolve the INPUT stream an instance derives from, out of its validated
     * config. First-class (not a naming convention) so the platform's derive
     * dispatcher can match flushed batches to instances without knowing any
     * type's config shape.
     */
    getInputStreamId(config: Config): string;
    /**
     * Transform one flushed batch and emit derived records via `ctx.sink`.
     * Best-effort post-commit: a throw is recorded as the instance's
     * `lastError` and never affects the input stream's ingest.
     */
    process(ctx: TelemetryDeriveContext<Config>): Promise<void>;
  };
  /**
   * PUSH: the OWNING PLUGIN serves an inbound endpoint (OTLP, a native ingest
   * route, ...) and shippers authenticate with a per-instance bearer token the
   * PLATFORM mints. Creating an instance mints the token (hash-only storage,
   * shown once, rotatable via `rotatePushToken`); the endpoint owner verifies
   * presented tokens through the platform's push-token verifier service
   * (`createPushTokenLookup` + the shared `IngestAuthenticator`), so ANY
   * plugin can contribute a push type - the built-in stream plugins are
   * ordinary consumers of the same seam. Tokens are scoped to their source
   * TYPE: a token minted for one push type never verifies for another.
   */
  push?: {
    /**
     * Prefix minted tokens carry (e.g. `ckms_`). Stable per type - it is the
     * only routing hint a raw token exposes and existing shipper tokens keep
     * their historical prefixes across the platform migration.
     */
    tokenPrefix: string;
    /** Inbound endpoints the UI renders setup snippets for. */
    endpoints: TelemetryPushEndpoint[];
  };
  /** Whether a pull instance may bind a satellite for edge execution. */
  supportsSatellite?: boolean;
}

/**
 * Identity helper so a source author gets full `Config` inference on the seam
 * contexts without annotating them.
 */
export function defineTelemetrySourceType<Config>(
  def: TelemetrySourceTypeDefinition<Config>,
): TelemetrySourceTypeDefinition<Config> {
  return def;
}

/** Extension point: any plugin contributes a source type. */
export interface TelemetrySourceExtensionPoint {
  register<TConfig>(definition: TelemetrySourceTypeDefinition<TConfig>): void;
}

/**
 * Register a telemetry source type (a way to pull or receive telemetry from
 * an external system).
 */
export const telemetrySourceExtensionPoint =
  createExtensionPoint<TelemetrySourceExtensionPoint>({
    plugin: pluginMetadata,
    id: "source",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
    description: "Register a telemetry source type (a way to pull or receive telemetry from an external system).",
    since: "1.0.0",
  });
