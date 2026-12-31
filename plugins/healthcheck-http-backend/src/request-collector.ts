import { z } from "zod";
import { field, Versioned, configString } from "@checkstack/common";
import {
  MAX_URL_CHARS,
  MAX_KEY_CHARS,
  MAX_VALUE_CHARS,
  MAX_LIST_ENTRIES,
  MAX_REQUEST_BODY_CHARS,
  MAX_TIMEOUT_MS,
} from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeRate,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  type InferAggregatedResult,
  urlForInstanceName,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultBoolean,
  healthResultJSONPath,
  healthResultSchema,
  healthResultHeaders,
} from "@checkstack/healthcheck-common";
import { defineCollectorResult } from "@checkstack/common";
import crypto from "node:crypto";
import {
  httpTransportPlugin,
  type HttpTransportClient,
} from "./transport-client";

// ============================================================================
// TRACE CONTEXT
// ============================================================================

/** The W3C `traceparent` header name, lowercased for case-insensitive checks. */
const TRACEPARENT_HEADER = "traceparent";

/**
 * Generate a fresh W3C trace context for one probe. `traceId` is 16 random
 * bytes (32 lowercase hex chars), `spanId` is 8 random bytes (16 lowercase hex
 * chars), both from the CSPRNG (`crypto.randomBytes`) - never `Math.random`.
 * The header is version `00`, sampled flag `01`.
 *
 * @returns the `traceId` and the ready-to-send `traceparent` header value.
 */
function buildTraceContext(): { traceId: string; traceparent: string } {
  const traceId = crypto.randomBytes(16).toString("hex");
  const spanId = crypto.randomBytes(8).toString("hex");
  return { traceId, traceparent: `00-${traceId}-${spanId}-01` };
}

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const requestConfigSchema = z.object({
  // Templatable: supports `{{ environment.baseUrl }}` etc. so one config
  // covers N environments. The `.url()` validation moves to POST-RENDER (see
  // `execute`) because the stored value `{{ environment.baseUrl }}/healthz` is
  // not itself a valid URL.
  url: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "https://example.com/health" })
    .max(MAX_URL_CHARS)
    .describe("The address to open, starting with https://")
    .meta({ title: "URL" }),
  method: field
    .enum(["GET", "POST", "PUT", "DELETE", "HEAD"], {
      label: "Method",
      description: "GET and HEAD only read. POST and PUT send data.",
      labels: { GET: "GET", POST: "POST", PUT: "PUT", DELETE: "DELETE", HEAD: "HEAD" },
    })
    .default("GET"),
  headers: z
    .array(
      z.object({
        name: z
          .string()
          .min(1)
          .max(MAX_KEY_CHARS)
          .describe("Header name, e.g. Authorization"),
        // Templatable: header values are a natural per-env case (auth hosts,
        // tenant ids). `name` stays literal.
        value: configString({ "x-templatable": true })
          .max(MAX_VALUE_CHARS)
          .describe("What is sent for this name."),
      }),
    )
    .max(MAX_LIST_ENTRIES)
    .optional()
    .describe("Request headers (at most 100)"),
  body: configString({
    "x-editor-types": ["none", "raw", "json", "yaml", "xml", "formdata"],
    "x-templatable": true,
  })
    .max(MAX_REQUEST_BODY_CHARS)
    .optional()
    .describe("What is sent with the request, for example JSON."),
  timeout: z
    .number()
    .int()
    .min(100)
    .max(MAX_TIMEOUT_MS)
    .default(30_000)
    .describe(
      "How long to wait for this request's response before it counts as failed, in milliseconds (100 to 600000)",
    )
    .meta({ title: "Request timeout" }),
  // Default-ON with opt-out: emit a fresh W3C `traceparent` header on every
  // request so a traced backend can correlate the probe with its server-side
  // spans. Unchecking it stops emission. Additive + defaulted: stored configs
  // predating this field parse as `true`, which is the intended default-on
  // rollout, so no schema-version bump / migration is required (the collector
  // config stays v1; the migration-chain contract test proves the chain).
  emitTraceparent: z
    .boolean()
    .default(true)
    .describe(
      "Send a trace header (W3C traceparent) with each request, so a backend with tracing can link this request to its own traces",
    )
    .meta({ title: "Send a trace header" }),
});

/**
 * Post-render validator for the HTTP `url`. The stored value is a plain
 * templatable string (no `.url()`); the executor renders `{{ environment.* }}`
 * per environment, then this re-validates the CONCRETE rendered URL. A bad
 * render (e.g. an empty environment yielding `/healthz`) surfaces as a clear
 * config error instead of a silent pass.
 */
const renderedUrlSchema = z.url({ protocol: /^https?$/ });

export type RequestConfig = z.infer<typeof requestConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const requestResultSchema = healthResultSchema({
  statusCode: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Status code",
    "x-chart-priority": 30,
    // Off by default: the raw status code is an identifier, not a quantity
    // with a meaningful baseline. Legitimate shifts (200 -> 301/302 redirects,
    // content negotiation) are not problems, while real availability loss is
    // already captured by the `success` boolean. Charting stays available for
    // opt-in.
    "x-anomaly-enabled": false,
  }),
  statusText: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Status",
    "x-anomaly-enabled": false,
  }),
  // Set only when this run actually emitted a `traceparent` header (i.e. the
  // `emitTraceparent` config was on AND the user did not supply their own
  // traceparent). Text-only, never an anomaly signal - it is an identifier, not
  // a quantity. NOT ephemeral: historical "View trace" needs it persisted.
  traceId: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Trace ID",
    "x-anomaly-enabled": false,
  }).optional(),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Response time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  body: healthResultJSONPath({ "x-ephemeral": true }),
  /**
   * Exact size of the response body in UTF-8 bytes (the stored body capture
   * and the in-memory body may be cut; this count never is).
   */
  bodyLength: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Body size",
    "x-chart-unit": "bytes",
    "x-chart-priority": 90,
    "x-anomaly-enabled": false,
  }),
  /**
   * SHA-256 (lowercase hex) of the WHOLE response body, past the memory cap
   * included. Pin it with an `equals` rule to be told when a page or file
   * changes (content change detection). Text-only, never an anomaly signal.
   */
  bodySha256: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Body SHA-256",
    "x-anomaly-enabled": false,
  }).optional(),
  /** True when the body exceeded the 5 MiB memory cap and was cut. */
  bodyTruncated: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Body truncated",
    "x-anomaly-enabled": false,
  }).optional(),
  /**
   * Response headers. Ephemeral: never stored on the run; the core captures
   * them (sensitive values masked) for the runs viewer, and rules can read
   * them with a JSONPath such as `$["content-type"]`.
   */
  headers: healthResultHeaders({ "x-chart-label": "Response headers" }).optional(),
  success: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "HTTP success",
    "x-chart-true-label": "successful",
    "x-chart-false-label": "failing",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
  }),
});

export type RequestResult = z.infer<typeof requestResultSchema>;

/** What a request result means to a user: assertable fields and defaults. */
export const requestResultContract = defineCollectorResult({
  schema: requestResultSchema,
  assertable: {
    statusCode: { label: "Status code", symptom: "returned an unexpected status code", kind: "number" },
    statusText: { label: "Status text", symptom: "returned unexpected status text", kind: "string" },
    responseTimeMs: { label: "Response time", symptom: "responded too slowly", kind: "duration", unit: "ms" },
    body: { label: "Response body", symptom: "returned an unexpected response body", kind: "json" },
    bodyLength: { label: "Body size", symptom: "returned an unexpected body size", kind: "bytes", unit: "bytes" },
    bodySha256: {
      label: "Body SHA-256",
      symptom: "returned changed content",
      kind: "string",
      description:
        "Hash of the whole response body. Compare it to a pinned value to detect content changes.",
    },
    bodyTruncated: { label: "Body truncated", symptom: "returned a body that was cut off", kind: "boolean" },
    headers: { label: "Response headers", symptom: "returned unexpected response headers", kind: "json" },
    success: { label: "HTTP success (2xx/3xx)", symptom: "returned an error status", kind: "boolean" },
    traceId: { label: "Trace ID", symptom: "returned an unexpected trace ID", kind: "string" },
  },
  defaults: [
    { field: "statusCode", operator: "lessThan", value: 400, expectedType: "number" },
  ],
});

// Aggregated result fields definition
const requestAggregatedFields = {
  avgResponseTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg response time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Latency: bias toward fewer false positives. Require several consecutive
    // anomalous buckets, ignore small absolute jitter (tens of ms) so fast
    // endpoints stay quiet, and require a meaningful relative jump.
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    // Availability percent: the canonical saturation/failure signal. Debounce
    // transient single-bucket dips and ignore sub-percent noise so only a real,
    // sustained drop alerts.
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 2,
  }),
};

// Type inferred automatically from field definitions
export type RequestAggregatedResult = InferAggregatedResult<
  typeof requestAggregatedFields
>;

// ============================================================================
// REQUEST COLLECTOR
// ============================================================================

/**
 * Built-in HTTP request collector.
 * Allows users to make HTTP requests and check responses.
 */
export class RequestCollector implements CollectorStrategy<
  HttpTransportClient,
  RequestConfig,
  RequestResult,
  typeof requestAggregatedFields
> {
  id = "request";
  label = "HTTP request";
  instanceNoun = { singular: "request", plural: "requests" };
  description = "Make an HTTP request and check the response";

  supportedPlugins = [httpTransportPlugin];

  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: RequestConfig | undefined;
    result: RequestResult | undefined;
  }): string | undefined {
    const url = urlForInstanceName({ url: config?.url });
    if (!config || !url) return undefined;
    return `${config.method ?? "GET"} ${url}`;
  }

  config = new Versioned({ version: 1, schema: requestConfigSchema });
  result = new Versioned({ version: 1, schema: requestResultSchema });
  resultContract = requestResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: requestAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: RequestConfig;
    client: HttpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<RequestResult>> {
    const startTime = Date.now();

    // Post-render validation: the stored `url` is a plain templatable string,
    // so `.url()` cannot run at store time. The executor has already rendered
    // `{{ environment.* }}` into `config.url` by the time we get here; validate
    // the CONCRETE rendered value now. A bad render (e.g. an empty environment)
    // yields a clear config error rather than a confusing fetch failure.
    const urlValidation = renderedUrlSchema.safeParse(config.url);
    if (!urlValidation.success) {
      return {
        result: {
          statusCode: 0,
          statusText: "Invalid URL",
          responseTimeMs: Date.now() - startTime,
          body: "",
          bodyLength: 0,
          success: false,
        },
        error: `Rendered URL is invalid (it must start with http:// or https://): ${JSON.stringify(config.url)}`,
      };
    }

    // Convert headers array to record
    const headers: Record<string, string> = {};
    for (const h of config.headers ?? []) {
      headers[h.name] = h.value;
    }

    // Emit a fresh W3C traceparent unless disabled, or unless the user already
    // configured their own traceparent header (any casing) - theirs wins and is
    // opaque to us, so we do NOT override it and do NOT record a traceId. This
    // mirrors the strategy's "don't override an explicit user header" precedent
    // (see mergeAuthHeader). The generated id is recorded on the result so a
    // "View trace" surface can correlate this run with the server-side spans.
    let emittedTraceId: string | undefined;
    const userSuppliedTraceparent = Object.keys(headers).some(
      (name) => name.toLowerCase() === TRACEPARENT_HEADER,
    );
    if (config.emitTraceparent && !userSuppliedTraceparent) {
      const { traceId, traceparent } = buildTraceContext();
      headers[TRACEPARENT_HEADER] = traceparent;
      emittedTraceId = traceId;
    }

    const response = await client.exec({
      url: config.url,
      method: config.method,
      headers,
      body: config.body,
      timeout: config.timeout,
    });

    const responseTimeMs = Date.now() - startTime;
    // `success` is an ASSERTABLE METRIC (2xx/3xx), not a collector-failure
    // signal. Receiving ANY response - including a 4xx/5xx - is a successful
    // collection: the server was reached and answered. A real transport failure
    // (DNS, connect, TLS, timeout, aborted) throws out of `client.exec` above
    // and the executor records it as a collector failure. We must NOT set the
    // `error` field here for a received-but-non-2xx response, otherwise the
    // executor hard-fails the run and assertions (e.g. "statusCode equals 404")
    // never get a chance to decide health.
    const success = response.statusCode >= 200 && response.statusCode < 400;

    return {
      result: {
        statusCode: response.statusCode,
        statusText: response.statusText,
        responseTimeMs,
        body: response.body ?? "",
        bodyLength:
          response.bodyBytes ??
          new TextEncoder().encode(response.body ?? "").byteLength,
        ...(response.bodySha256 === undefined
          ? {}
          : { bodySha256: response.bodySha256 }),
        ...(response.bodyTruncated ? { bodyTruncated: true } : {}),
        headers: response.headers,
        success,
        // Only present when this run actually emitted the header (same id).
        ...(emittedTraceId === undefined ? {} : { traceId: emittedTraceId }),
      },
    };
  }

  mergeResult(
    { existing, run: newRun }: { existing: RequestAggregatedResult | undefined; run: HealthCheckRunForAggregation<RequestResult> },
  ): RequestAggregatedResult {
    return {
      avgResponseTimeMs: mergeAverage(
        { existing: existing?.avgResponseTimeMs, value: newRun.metadata?.responseTimeMs },
      ),
      successRate: mergeRate({ existing: existing?.successRate, success: newRun.metadata?.success }),
    };
  }
}
