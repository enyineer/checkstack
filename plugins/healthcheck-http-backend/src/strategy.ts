import { z } from "zod";
import {
  field,
  Versioned,
  configString,
  configBoolean,
  secret,
  type Logger,
  migrationChain,
  requiredMessage,
} from "@checkstack/common";
import {
  resolveOutboundCaIf,
  withTrustCheckstackCertificates,
  createBoundedFetch,
  createGuardedFetch,
  DEFAULT_EGRESS_DENY_CIDRS,
  resolveAndValidateHost,
  type GuardedLookupFn,
  MAX_LIST_ENTRIES,
  MAX_IDENTIFIER_CHARS,
  MAX_CREDENTIAL_CHARS,
  MAX_PEM_CHARS,
  MAX_URL_CHARS,
  TransportStageError,
  classifyTransportStage,
} from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedCounter,
  mergeCounter,
  type InferAggregatedResult,
  type ConnectedClient,
  type TransportTimings,
  allowedHostsConfig,
  allowedHostsOf,
  assertAllowedHost,
  baseStrategyConfigSchema,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import { extractErrorMessage, type TransportStageId } from "@checkstack/common";
import { readBodyCapped } from "./body-reader";
import { lookup as dnsLookup } from "node:dns/promises";
import tls from "node:tls";
import {
  healthResultString,
  healthResultSchema,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  probeConnectTiming,
  type ConnectProbeOptions,
  type ConnectProbeResult,
} from "./connect-probe";
import {
  httpTransportPlugin,
  type HttpTransportClient,
  type HttpRequest,
  type HttpResponse,
} from "./transport-client";
import {
  buildProxyUrl,
  describeProxyUrlProblem,
  resolveGuardedHost,
} from "./proxy";

/** Redirect hop budget, matching native `fetch`'s limit of 20. */
const MAX_REDIRECTS = 20;

/** The guarded fetch only logs at debug; the collector has no log sink here. */
/**
 * No limit that FAILS the request: a server answering with a huge body has
 * answered, so the status, timing and headers are still results. Memory is
 * bounded by `readBodyCapped`, which keeps the start of the body and discards
 * the rest; the request timeout bounds the time.
 */
const probeFetch = createBoundedFetch({
  maxResponseBytes: Number.POSITIVE_INFINITY,
});

const silentLogger: Logger = {
  info() {},
  warn() {},
  error() {},
  debug() {},
};

const systemLookup: GuardedLookupFn = (hostname) =>
  dnsLookup(hostname, { all: true });

/**
 * Memoize a resolver for ONE run, so the same host is resolved at most once per
 * run (the pre-flight and the guarded redirect follower share it). Never shared
 * across runs: each run sees fresh DNS.
 */
function memoizeLookup(lookupFn: GuardedLookupFn): GuardedLookupFn {
  const cache = new Map<
    string,
    Promise<Array<{ address: string; family: number }>>
  >();
  return (hostname) => {
    const hit = cache.get(hostname);
    if (hit) return hit;
    const pending = lookupFn(hostname);
    cache.set(hostname, pending);
    return pending;
  };
}

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Supported authentication schemes for outbound HTTP health-check requests.
 * - none: no Authorization header is set (default)
 * - basic: `Authorization: Basic base64(<username>:<password>)`
 * - token: `Authorization: Bearer <token>`
 */
export const HTTP_AUTH_TYPES = ["none", "basic", "token"] as const;

/**
 * HTTP health check configuration schema.
 * Global defaults only - action params moved to RequestCollector.
 *
 * `egressDenyCidrs` extends the SSRF guard's default denylist. The collector
 * runs in-process on the trusted core, so it always refuses to connect to
 * cloud-metadata + link-local ranges (the secure default); operators can add
 * further CIDRs here (e.g. to block a sensitive internal range) WITHOUT losing
 * the metadata/link-local block. Leaving it unset keeps the secure default.
 * RFC1918 / internal probing stays allowed by default (a monitoring tool's job).
 *
 * The auth fields hide behind the `authType` picker via `x-hidden-when`; the
 * `""` entry covers configs stored before the field existed (no value in the
 * form until the default is applied). Their conditional requiredness lives in
 * the superRefine below, mirroring the Jira connection config pattern.
 *
 * Optional + additive: existing stored configs (which lack these fields)
 * remain valid, so no schema-version bump / migration is required.
 */
export const httpHealthCheckConfigSchema = baseStrategyConfigSchema
  .extend({
    egressDenyCidrs: z
      .array(
        z
          .string()
          .min(1)
          .max(64)
          .describe("CIDR range, e.g. 10.0.0.0/8 or fd00::/8"),
      )
      .max(MAX_LIST_ENTRIES)
      .optional()
      .describe(
        "Extra IP ranges (CIDR notation, e.g. 10.0.0.0/8) this check must never connect to. Cloud metadata and link-local addresses are always blocked; these ranges are added on top.",
      )
      .meta({ title: "Blocked IP ranges" }),
    authType: field
      .enum(HTTP_AUTH_TYPES, {
        label: "Authentication",
        description: "Authentication for outbound requests",
        labels: {
          none: { label: "None", description: "Send no credentials" },
          basic: { label: "Basic", description: "Username and password" },
          token: { label: "Bearer token", description: "An Authorization: Bearer token" },
        },
      })
      .default("none"),
    authUsername: configString({
      "x-hidden-when": { authType: ["none", "token", ""] },
    })
      .max(MAX_IDENTIFIER_CHARS)
      .optional()
      .describe("Username for Basic authentication")
      .meta({ title: "Username" }),
    authPassword: secret({
      id: "authPassword",
      "x-hidden-when": { authType: ["none", "token", ""] },
    })
      .max(MAX_CREDENTIAL_CHARS)
      .optional()
      .describe("Password for Basic authentication")
      .meta({ title: "Password" }),
    authToken: secret({
      id: "authToken",
      "x-hidden-when": { authType: ["none", "basic", ""] },
    })
      .max(MAX_CREDENTIAL_CHARS)
      .optional()
      .describe("Token sent as Authorization: Bearer <token>")
      .meta({ title: "Bearer token" }),
    // Templatable so a proxy can vary per environment (a staging proxy vs a
    // production one) from a single check configuration.
    proxyUrl: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "http://proxy.internal:3128" })
      .max(MAX_URL_CHARS)
      .optional()
      .describe(
        "Send requests through an HTTP proxy, e.g. http://proxy.internal:3128. " +
          "Checkstack then connects only to the proxy: the blocked address ranges " +
          "apply to the proxy's address, and the proxy looks up and reaches the " +
          "target. Leave empty to connect directly.",
      )
      .meta({ title: "Proxy URL" }),
    proxyUsername: configString({
      "x-hidden-when": { proxyUrl: [""] },
    })
      .max(MAX_IDENTIFIER_CHARS)
      .optional()
      .describe("Username for the proxy, if it requires one")
      .meta({ title: "Proxy username" }),
    proxyPassword: secret({
      id: "proxyPassword",
      "x-hidden-when": { proxyUrl: [""] },
    })
      .max(MAX_CREDENTIAL_CHARS)
      .optional()
      .describe("Password for the proxy, if it requires one")
      .meta({ title: "Proxy password" }),
    clientCertificate: secret({
      id: "clientCertificate",
      "x-multiline": true,
    })
      .max(MAX_PEM_CHARS)
      .optional()
      .describe(
        "Client certificate (PEM) presented to servers that require mutual TLS (mTLS). Set it together with the private key.",
      )
      .meta({ title: "Client certificate" }),
    clientKey: secret({ id: "clientKey", "x-multiline": true })
      .max(MAX_PEM_CHARS)
      .optional()
      .describe("Private key (PEM) of the client certificate.")
      .meta({ title: "Client private key" }),
    trustCheckstackCertificates: configBoolean({})
      .default(true)
      .describe(
        "Also trust the certificates added under Settings > Outbound network > Trusted certificates when verifying the target's certificate. The system root certificates stay trusted.",
      )
      .meta({ title: "Trust Checkstack's certificates" }),
    ...allowedHostsConfig,
  })
  .superRefine((data, ctx) => {
    if (data.proxyUrl !== undefined && data.proxyUrl.trim().length > 0) {
      const issue = describeProxyUrlProblem({ proxyUrl: data.proxyUrl });
      if (issue) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: issue,
          path: ["proxyUrl"],
        });
      }
    }
    if (data.clientCertificate && !data.clientKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A client certificate needs its private key",
        path: ["clientKey"],
      });
    }
    if (data.clientKey && !data.clientCertificate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A client private key needs its certificate",
        path: ["clientCertificate"],
      });
    }
    if (data.proxyPassword && !data.proxyUsername) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: requiredMessage({ field: "the proxy username" }),
        path: ["proxyUsername"],
      });
    }
    if (data.authType === "basic") {
      if (!data.authUsername) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: requiredMessage({ field: "username" }),
          path: ["authUsername"],
        });
      }
      if (!data.authPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: requiredMessage({ field: "password" }),
          path: ["authPassword"],
        });
      }
    }
    if (data.authType === "token" && !data.authToken) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: requiredMessage({ field: "token" }),
        path: ["authToken"],
      });
    }
  });

export type HttpHealthCheckConfig = z.infer<typeof httpHealthCheckConfigSchema>;

/**
 * Build the `Authorization` header value for the configured auth scheme, or
 * `undefined` when the check runs unauthenticated. Basic credentials are
 * base64-encoded as `<username>:<password>` per RFC 7617.
 */
export function buildAuthorizationHeader({
  config,
}: {
  config: Pick<
    HttpHealthCheckConfig,
    "authType" | "authUsername" | "authPassword" | "authToken"
  >;
}): string | undefined {
  switch (config.authType) {
    case "basic": {
      const credentials = Buffer.from(
        `${config.authUsername ?? ""}:${config.authPassword ?? ""}`,
        "utf8",
      ).toString("base64");
      return `Basic ${credentials}`;
    }
    case "token": {
      return `Bearer ${config.authToken ?? ""}`;
    }
    default: {
      return undefined;
    }
  }
}

/**
 * Merge the strategy-level auth header into a request's headers. A collector
 * that explicitly sets its own `Authorization` header (any casing) wins over
 * the strategy config - the more specific setting takes precedence.
 */
function mergeAuthHeader({
  headers,
  authHeader,
}: {
  headers: Record<string, string> | undefined;
  authHeader: string | undefined;
}): Record<string, string> | undefined {
  if (!authHeader) return headers;
  const hasExplicitAuth = Object.keys(headers ?? {}).some(
    (name) => name.toLowerCase() === "authorization",
  );
  if (hasExplicitAuth) return headers;
  return { ...headers, Authorization: authHeader };
}

// The migrate input is `unknown` per the versioning chain, so narrowing is
// done with `typeof`/`in` guards (no casts).

/** Type guard: the migrate input is a plain object whose keys can be probed. */
function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === "object" && data !== null;
}

/** A pre-v3 config blob: still carries the request fields moved to RequestCollector. */
type HttpConfigLegacy = Record<string, unknown> &
  (
    | { url: unknown }
    | { method: unknown }
    | { headers: unknown }
    | { body: unknown }
  );

/** A stored config at v1 or v2: a legacy blob or one already in the v3 shape. */
type HttpConfigStored =
  HttpConfigLegacy | z.input<typeof httpHealthCheckConfigSchema>;

function isHttpConfigLegacy(data: HttpConfigStored): data is HttpConfigLegacy {
  return (
    isRecord(data) &&
    ("url" in data || "method" in data || "headers" in data || "body" in data)
  );
}

/** Read a numeric `timeout` field from a legacy/current config blob. */
function readTimeout(data: unknown): number | undefined {
  if (!isRecord(data)) return undefined;
  const value = data.timeout;
  return typeof value === "number" ? value : undefined;
}

/** Per-run result metadata */
const httpResultMetadataSchema = healthResultSchema({
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type HttpResultMetadata = z.infer<typeof httpResultMetadataSchema>;

/** Aggregated field definitions for bucket merging */
const httpAggregatedFields = {
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
    // Off by default: a raw per-bucket error COUNT scales with how many runs
    // land in the bucket, so it has no stable baseline and drifts with traffic
    // volume. The percent form of the same signal (`successRate`) is the one
    // that alerts; this absolute twin stays chart-only to avoid duplicate,
    // noisy alerting.
    "x-anomaly-enabled": false,
  }),
};

type HttpAggregatedResult = InferAggregatedResult<typeof httpAggregatedFields>;

// ============================================================================
// STRATEGY
// ============================================================================

export class HttpHealthCheckStrategy extends HealthCheckStrategyBase<
  HttpHealthCheckConfig,
  HttpTransportClient,
  HttpResultMetadata,
  typeof httpAggregatedFields
> {
  id = "http";
  transport = httpTransportPlugin;
  label = "HTTP or HTTPS";
  description = "Request a URL and check the response";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = false;
  example = "a web address";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "website",
      label: "Website or API",
      description: "Request a URL and check the status code, response time and content.",
      icon: "Globe",
      featuredOrder: 1,
      collectors: [{ collectorId: "healthcheck-http.request" }],
    },
    {
      id: "flow",
      label: "Multi-step HTTP request",
      description: "Several requests in order, for example sign in and then load a page.",
      icon: "ListOrdered",
      featuredOrder: 2,
      collectors: [{ collectorId: "healthcheck-http.flow" }],
    },
  ];

  /**
   * Process-local per-origin TCP/TLS connect-timing samples.
   *
   * The real request goes through Bun's `fetch`, which pools and REUSES
   * connections across runs (verified: warm reuse survives 20s+ idle gaps), so
   * paying a fresh `node:tls` probe handshake on EVERY run is wasteful twice
   * over: it mis-reports the reused request's real latency (the reused request
   * pays ~no connect/TLS) and it doubles the connection count under a burst
   * (fetch's connection + the probe's). Instead we refresh this sample in the
   * BACKGROUND at most once per origin per TTL and read the `connect`/`tls`
   * timing + `wait` derivation from it. This is pod-local bookkeeping only (a
   * timing hint, never a source of truth); a cold pod simply re-probes once per
   * origin.
   *
   * The probe is NEVER awaited on a request's critical path: pinned to one
   * resolved IP, it can be far slower than the reused `fetch` (e.g. an
   * intermittent IPv6 SYN retry the real request never pays), and the collector
   * contract requires best-effort timing to never delay the check.
   */
  private readonly connectSamples = new Map<
    string,
    { connectMs?: number; tlsMs?: number; at: number }
  >();

  /**
   * Origins with a background connect-probe currently in flight. Dedupes a herd
   * of same-origin checks so only ONE refresh probe runs per origin at a time.
   */
  private readonly connectProbesInFlight = new Set<string>();

  /**
   * @param lookupFn DNS resolver used by the SSRF guard. Defaults to the system
   *   resolver (`resolveAndValidateHost`'s built-in). Injectable so tests can
   *   drive the guard deterministically without real network DNS.
   * @param timingOptions Injectables for the connect-timing probe + its sample
   *   cache (all optional; defaults are production-correct).
   */
  constructor(
    private readonly lookupFn?: (
      hostname: string,
    ) => Promise<Array<{ address: string; family: number }>>,
    private readonly timingOptions: {
      /** TCP/TLS probe. Defaults to the real `probeConnectTiming`. */
      probeFn?: (options: ConnectProbeOptions) => Promise<ConnectProbeResult>;
      /** Wall clock (ms) for sample aging. Defaults to `Date.now`. */
      now?: () => number;
      /** Per-origin connect/TLS sample TTL in ms. Defaults to 60_000. */
      connectSampleTtlMs?: number;
    } = {},
  ) {
    super();
  }

  config: Versioned<HttpHealthCheckConfig> = new Versioned({
    version: 4, // v4 adds trustCheckstackCertificates (v3: action params moved to RequestCollector)
    schema: httpHealthCheckConfigSchema,
    migrations: migrationChain<HttpConfigStored>({
      examples: [{ url: "https://example.com/health", method: "GET" }],
    })
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Add timeout field",
        // IDEMPOTENT: only a genuine v1 blob carries url/method. If neither is
        // present the data is already v2+ — pass it through untouched.
        migrate: (data): HttpConfigStored => {
          if (isRecord(data) && ("url" in data || "method" in data)) {
            return { ...data, timeout: readTimeout(data) ?? 30_000 };
          }
          return data;
        },
      })
      .step({
        fromVersion: 2,
        toVersion: 3,
        description:
          "Remove url/method/headers/body (moved to RequestCollector)",
        // IDEMPOTENT: only a genuine v2 blob still carries the moved fields. An
        // already-v3 blob (just `{ timeout }`) passes through untouched.
        migrate: (data) => {
          if (isHttpConfigLegacy(data)) {
            return { timeout: readTimeout(data) };
          }
          return data;
        },
      })
      .step({
        fromVersion: 3,
        toVersion: 4,
        description:
          "Add trustCheckstackCertificates (enabled for existing checks)",
        // IDEMPOTENT: an explicit choice is kept; only a missing field is set.
        migrate: (data) => withTrustCheckstackCertificates(data),
      }),
  });

  result: Versioned<HttpResultMetadata> = new Versioned({
    version: 3,
    schema: httpResultMetadataSchema,
    // The result version tracks the strategy version (bumped in lockstep
    // with the createClient refactor); the result SHAPE never changed, so
    // these are pass-through migrations. They are required for a COMPLETE
    // v1->v3 chain (enforced at construction) so a genuinely-v1 stored
    // result still reads back via assume-v1-on-read.
    migrations: migrationChain<z.input<typeof httpResultMetadataSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no result changes)",
        migrate: (data) => data,
      })
      .step({
        fromVersion: 2,
        toVersion: 3,
        description:
          "Move request params to RequestCollector (no result changes)",
        migrate: (data) => data,
      }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: httpAggregatedFields,
  });

  mergeResult(
    { existing, run: newRun }: { existing: HttpAggregatedResult | undefined; run: HealthCheckRunForAggregation<HttpResultMetadata> },
  ): HttpAggregatedResult {
    const hasError = !!newRun.metadata?.error;
    return {
      errorCount: mergeCounter({ existing: existing?.errorCount, increment: hasError }),
    };
  }

  /**
   * Create an HTTP transport client for one-shot requests.
   * All request parameters come from the collector (RequestCollector).
   */
  protected async connect(
    { config: validatedConfig }: { config: HttpHealthCheckConfig },
  ): Promise<ConnectedClient<HttpTransportClient>> {
    // Strategy-level auth: computed once from the validated config; merged
    // into every request unless the collector sets its own Authorization.
    const authHeader = buildAuthorizationHeader({ config: validatedConfig });

    // SSRF secure default: deny cloud-metadata + link-local always, plus any
    // operator-configured extra ranges. This collector runs IN-PROCESS on the
    // trusted core, so without this guard a healthcheck author could point a
    // check at http://169.254.169.254/... and read the response body.
    const denyCidrs = [
      ...DEFAULT_EGRESS_DENY_CIDRS,
      ...(validatedConfig.egressDenyCidrs ?? []),
    ];
    const lookupFn = this.lookupFn;
    // The engine compares the address of the config. A redirect and the later
    // steps of a flow are only known here, so every request is compared too.
    const allowedHosts = allowedHostsOf({ config: validatedConfig });

    // Optional egress proxy. When set, this is the ONLY host this process
    // connects to, so it - not the target - is what the SSRF denylist guards,
    // and the target is left for the proxy to resolve. See `proxy.ts` for the
    // full rationale.
    const proxyUrl = buildProxyUrl({
      proxyUrl: validatedConfig.proxyUrl,
      username: validatedConfig.proxyUsername,
      password: validatedConfig.proxyPassword,
    });
    const proxyOption = proxyUrl === undefined ? {} : { proxy: proxyUrl };

    // Connect-timing probe + its per-origin sample cache. Captured here (not via
    // `this`) because `exec` below is an object-literal method whose `this` is
    // the client, not the strategy.
    const probeFn = this.timingOptions.probeFn ?? probeConnectTiming;
    const nowMs = this.timingOptions.now ?? Date.now;
    const sampleTtlMs = this.timingOptions.connectSampleTtlMs ?? 60_000;
    const connectSamples = this.connectSamples;
    const connectProbesInFlight = this.connectProbesInFlight;

    // Mutable per-run timings holder. `exec` writes the request's transport
    // phases here so the executor can lift them into `metadata.timings`.
    const timings: TransportTimings = {};

    const client: HttpTransportClient = {
      async exec(request: HttpRequest): Promise<HttpResponse> {
        const controller = new AbortController();
        const timeoutMs = request.timeout ?? validatedConfig.timeout;
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        // Where the request is, so a transport failure names its stage
        // (DNS > Connect/TLS > Request > Response) in the runs viewer.
        let phase: "dns" | "request" | "response" = "dns";

        try {
          // SSRF guard: resolve the host and reject any denied range (cloud
          // metadata / link-local, plus operator extras) BEFORE issuing the
          // request. We then `fetch` the ORIGINAL url verbatim - we do NOT pin
          // the connection to the resolved IP. Pinning (rewriting the URL host
          // to the IP + overriding the Host header + TLS SNI) breaks HTTP/2
          // origins, whose authority comes from the URL's `:authority`
          // pseudo-header, not the `Host` header - which is exactly what made
          // real hosts like google.com answer 404/429 instead of 200. Issuing
          // the original request keeps it byte-identical to a plain fetch.
          //
          // Trade-off: because `fetch` re-resolves DNS itself, this pre-flight
          // validation has a DNS-rebind TOCTOU window (a host could resolve to
          // an allowed IP here and a denied one at connect time). It still
          // blocks the common cases - a host that statically resolves to a
          // denied range, and direct denied IP literals. The resolved IP is
          // reused only for the best-effort timing probe below.
          const requestUrl = new URL(request.url);
          // Native `fetch` (used behind a proxy) also reads local and inline
          // resources; this check only ever talks to web servers. A redirect
          // to another scheme is refused by `fetch` and by the guarded fetch.
          if (!isWebUrl({ url: requestUrl })) {
            throw new Error(
              `Only http and https URLs can be requested, got ${requestUrl.protocol}`,
            );
          }
          assertAllowedHost({ allowedHosts, address: requestUrl.href });
          // Per-run memoized resolver: the pre-flight below and the guarded
          // redirect follower share it, so the first hop is resolved ONCE (the
          // follower re-validates it without a second DNS round-trip) while
          // every redirect hop to a new host is resolved + validated fresh.
          const runLookup = memoizeLookup(lookupFn ?? systemLookup);
          // Behind a proxy the guarded host is the PROXY's: it is the only host
          // we connect to, and the target is frequently resolvable only by the
          // proxy itself (split-horizon DNS), so pre-resolving it here would
          // reject valid checks while proving nothing about the real egress.
          const guarded = resolveGuardedHost({
            targetUrl: requestUrl,
            proxyUrl: validatedConfig.proxyUrl,
          });
          const dnsStart = performance.now();
          const target = await resolveAndValidateHost({
            host: guarded.host,
            denyCidrs,
            lookupFn: runLookup,
          });
          const dnsMs = Math.max(0, performance.now() - dnsStart);
          phase = "request";
          const isHttps = requestUrl.protocol === "https:";
          // The trusted CA list (system roots + Checkstack's Trusted
          // certificates) is read per request, never cached, so a certificate
          // added in the UI applies without a restart. A TLS handshake that
          // cannot complete still surfaces as a transport error.
          const trustedCa = isHttps
            ? await resolveOutboundCaIf({
                trust: validatedConfig.trustCheckstackCertificates,
              })
            : undefined;
          // Option off: pin the system roots explicitly so the process-wide
          // fetch trust wrapper does not add the extra certificates.
          let tlsCa: string[] | undefined;
          if (isHttps && trustedCa) {
            tlsCa = trustedCa;
          } else if (
            isHttps &&
            validatedConfig.trustCheckstackCertificates === false
          ) {
            tlsCa = [...tls.rootCertificates];
          }
          // mTLS: the client certificate is presented to every https server
          // this check talks to (the TLS handshake is the only place it goes).
          const clientIdentity =
            isHttps && validatedConfig.clientCertificate && validatedConfig.clientKey
              ? {
                  cert: validatedConfig.clientCertificate,
                  key: validatedConfig.clientKey,
                }
              : {};
          const tlsOption: {
            tls?: { ca?: string[]; cert?: string; key?: string };
          } =
            tlsCa || "cert" in clientIdentity
              ? { tls: { ...(tlsCa ? { ca: tlsCa } : {}), ...clientIdentity } }
              : {};
          const port =
            requestUrl.port === ""
              ? isHttps
                ? 443
                : 80
              : Number(requestUrl.port);

          // Connect/TLS timing comes from a short-lived raw probe to the SAME
          // validated IP: Bun's `fetch` socket exposes no connect/handshake
          // events, but raw net/tls sockets do. Because `fetch` REUSES pooled
          // connections across runs, a fresh probe on every run would both
          // mis-report the reused request's latency and double the connection
          // count under a burst. So we refresh the per-origin sample in the
          // BACKGROUND at most once per origin per TTL and read the timing from
          // it. The probe is NEVER awaited here: pinned to one resolved IP it can
          // be far slower than the reused fetch (e.g. an intermittent IPv6 SYN
          // retry), and best-effort timing must never delay the check.
          const originKey = `${requestUrl.protocol}//${requestUrl.hostname}:${port}`;
          const cachedSample = connectSamples.get(originKey);
          const sampleFresh =
            cachedSample !== undefined &&
            nowMs() - cachedSample.at < sampleTtlMs;
          // The probe opens a raw socket to the resolved TARGET ip. Behind a
          // proxy that measures a path the request never takes, so it is
          // skipped: omitting connectMs/tlsMs is honest, reporting a
          // direct-connection timing for a proxied request is not.
          if (
            !guarded.viaProxy &&
            !sampleFresh &&
            !connectProbesInFlight.has(originKey)
          ) {
            connectProbesInFlight.add(originKey);
            // Fire-and-forget: updates the cache for SUBSEQUENT runs. Its own
            // internal timeout bounds it; probeConnectTiming never rejects, but
            // the catch keeps this defensive and lint-clean.
            void probeFn({
              ip: target.ip,
              port,
              tls: isHttps,
              servername: requestUrl.hostname,
              timeoutMs,
              ...(trustedCa ? { ca: trustedCa } : {}),
            })
              .then((probed) => {
                connectSamples.set(originKey, {
                  connectMs: probed.connectMs,
                  tlsMs: probed.tlsMs,
                  at: nowMs(),
                });
              })
              .catch(() => {
                // best-effort timing only
              })
              .finally(() => {
                connectProbesInFlight.delete(originKey);
              });
          }

          // `fetch` resolves at the response HEADERS (time-to-first-byte);
          // consuming the body is the transfer phase.
          //
          // Redirects: a direct request follows them MANUALLY through the
          // platform's guarded fetch, re-validating EVERY hop's host against the
          // same denylist (a 3xx to 169.254.169.254 must not bypass the
          // pre-flight above). Semantics match native `fetch`: up to 20 hops,
          // POST -> GET on 301/302, -> GET on 303 (HEAD stays HEAD), 307/308
          // replay, and Authorization/Cookie dropped on a cross-origin hop.
          // Behind a proxy the proxy is the egress boundary (it resolves every
          // hop itself), so native redirect following is kept unchanged there.
          const manualRedirect = request.redirect === "manual";
          const fetchImpl = guarded.viaProxy
            ? probeFetch
            : createGuardedFetch({
                logger: silentLogger,
                denyCidrs,
                lookupFn: runLookup,
                maxResponseBytes: Number.POSITIVE_INFINITY,
                // `0` returns the first 3xx unfollowed: a multi-step caller
                // follows it itself, through this same guarded exec.
                maxRedirects: manualRedirect ? 0 : MAX_REDIRECTS,
                // Keep NATIVE fetch per hop (not the guarded fetch's DNS-pinned
                // node:http transport): health checks need HTTP/2 and fetch's
                // connection reuse / timing model. Each hop is still pre-flight
                // validated; a narrow DNS-rebind window remains for health
                // checks only (documented on the health-checks page).
                fetchImpl: allowedHosts
                  ? Object.assign(
                      async (...args: Parameters<typeof fetch>) => {
                        const [input] = args;
                        assertAllowedHost({
                          allowedHosts,
                          address:
                            input instanceof Request ? input.url : String(input),
                        });
                        return probeFetch(...args);
                      },
                      { preconnect: probeFetch.preconnect },
                    )
                  : probeFetch,
              });
          const fetchStart = performance.now();
          const response = await fetchImpl(request.url, {
            method: request.method,
            headers: mergeAuthHeader({
              headers: request.headers,
              authHeader: request.strategyAuth === false ? undefined : authHeader,
            }),
            body: request.body,
            signal: controller.signal,
            // Behind a proxy native fetch follows redirects; honor a manual
            // request there too. With allowed hosts the redirect itself is the
            // answer, because native fetch would follow it to any host.
            ...(guarded.viaProxy && (manualRedirect || allowedHosts)
              ? { redirect: "manual" as const }
              : {}),
            ...proxyOption,
            ...tlsOption,
          });
          const ttfbMs = Math.max(0, performance.now() - fetchStart);
          phase = "response";

          // Read body BEFORE clearing the timeout - body streaming can also hang.
          // Memory-capped: at most 5 MiB is held, the exact size is counted.
          const transferStart = performance.now();
          const capped = await readBodyCapped({ response });
          const body = capped.text;
          const transferMs = Math.max(0, performance.now() - transferStart);

          clearTimeout(timeoutId);

          // Read whatever connect/TLS sample the background probe has cached for
          // this origin (possibly none on the very first run to it, until the
          // background probe resolves). Never derived from a probe on this run's
          // critical path.
          const latest = connectSamples.get(originKey);
          const sample: { connectMs?: number; tlsMs?: number } = latest
            ? { connectMs: latest.connectMs, tlsMs: latest.tlsMs }
            : {};

          // Server wait = time-to-first-byte minus the connection setup we could
          // measure. Clamped: the probe is a parallel connection, so on a warm
          // path its setup can exceed the request's ttfb.
          const waitMs = Math.max(
            0,
            ttfbMs - ((sample.connectMs ?? 0) + (sample.tlsMs ?? 0)),
          );

          // Last-request-wins: reset then write this request's phases.
          delete timings.dnsMs;
          delete timings.connectMs;
          delete timings.tlsMs;
          delete timings.waitMs;
          delete timings.transferMs;
          delete timings.processingMs;
          timings.dnsMs = dnsMs;
          if (sample.connectMs !== undefined)
            timings.connectMs = sample.connectMs;
          if (sample.tlsMs !== undefined) timings.tlsMs = sample.tlsMs;
          timings.waitMs = waitMs;
          timings.transferMs = transferMs;

          const headers: Record<string, string> = {};
          for (const [key, value] of response.headers) {
            headers[key.toLowerCase()] = value;
          }

          // A received response - INCLUDING a 4xx/5xx - returns normally and is
          // an assertable metric (never an error). Only a genuine transport
          // failure (DNS, connect, TLS, timeout, abort) throws.
          return {
            statusCode: response.status,
            statusText: response.statusText,
            headers,
            body,
            bodyBytes: capped.byteLength,
            bodyTruncated: capped.truncated,
            bodySha256: capped.sha256,
            setCookies: response.headers.getSetCookie(),
            contentType: headers["content-type"],
          };
        } catch (error) {
          clearTimeout(timeoutId);
          throw toStageError({ error, phase, aborted: controller.signal.aborted });
        }
      },
    };

    return {
      client,
      timings,
      close: async () => {
        // HTTP is stateless, nothing to close
      },
    };
  }
}

/** Is this a URL a web server answers (http or https)? */
export function isWebUrl({ url }: { url: URL }): boolean {
  return url.protocol === "http:" || url.protocol === "https:";
}

/**
 * Name the stage a transport failure happened in. Before the request is sent
 * it is DNS (resolution / SSRF pre-flight); while waiting for headers the
 * error itself tells connect vs TLS vs request; after the headers it is the
 * response (body transfer). A timeout keeps the stage it happened in.
 */
export function toStageError({
  error,
  phase,
  aborted,
}: {
  error: unknown;
  phase: "dns" | "request" | "response";
  aborted: boolean;
}): TransportStageError {
  if (error instanceof TransportStageError) return error;
  let stage: TransportStageId;
  if (phase === "request" && !aborted) {
    const classified = classifyTransportStage(error);
    stage = classified === "response" ? "request" : classified;
  } else {
    stage = phase;
  }
  const message = aborted
    ? `Request timed out during ${stage}`
    : extractErrorMessage(error);
  return new TransportStageError({ stage, message, cause: error });
}
