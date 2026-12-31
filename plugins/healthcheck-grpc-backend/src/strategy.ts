import {
  LINK_LOCAL_AND_METADATA_CIDRS,
  resolveAndValidateAddresses,
  SsrfBlockedError,
} from "@checkstack/backend-api";
import { tlsServerName, withGuardedAddress } from "@checkstack/net-probe-utils";
import { z } from "zod";
import { isIPv6 } from "node:net";
import * as grpc from "@grpc/grpc-js";
import {
  MAX_HOSTNAME_CHARS,
  MAX_IDENTIFIER_CHARS,
  resolveEgressProxy,
  resolveOutboundCaIf,
  withTrustCheckstackCertificates,
} from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  aggregatedCounter,
  mergeAverage,
  mergeRate,
  mergeCounter,
  type ConnectedClient,
  type TransportTimings,
  type InferAggregatedResult,
  baseStrategyConfigSchema,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultString,
  healthResultSchema,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import { decodeHealthResponse, encodeHealthRequest } from "./health-wire";
import {
  grpcTransportPlugin,
  type GrpcTransportClient,
  type GrpcHealthRequest,
  type GrpcHealthResponse,
} from "./transport-client";
import {
  extractErrorMessage,
  Versioned,
  configString,
  migrationChain,
} from "@checkstack/common";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * gRPC Health Checking Protocol status values
 */
export const GrpcHealthStatus = z.enum([
  "UNKNOWN",
  "SERVING",
  "NOT_SERVING",
  "SERVICE_UNKNOWN",
]);

export type GrpcHealthStatusType = z.infer<typeof GrpcHealthStatus>;

/**
 * Configuration schema for gRPC health checks.
 */
export const grpcConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable: supports `{{ environment.host }}` etc. so one config covers N
  // environments. Presence is enforced POST-RENDER in `createClient` (an empty
  // render must not silently dial an empty host).
  host: configString({ "x-templatable": true, "x-placeholder": "grpc.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: z.number().int().min(1).max(65_535).describe("Often 50051, or 443 with TLS."),
  service: z
    .string()
    .max(MAX_IDENTIFIER_CHARS)
    .default("")
    .describe("Service name to check (empty for server health)"),
  useTls: z.boolean().default(false).describe(
      "Connect with TLS (encrypted)",
    )
    .meta({ title: "Use TLS" }),
  trustCheckstackCertificates: z
    .boolean()
    .default(true)
    .describe(
      "Also trust the certificates added under Settings > Outbound network > Trusted certificates (only applies when TLS is on). The system root certificates stay trusted.",
    )
    .meta({ title: "Trust Checkstack's certificates" }),
});

export type GrpcConfig = z.infer<typeof grpcConfigSchema>;

/**
 * Post-render validator for the connection `host`. The stored value is a plain
 * templatable string, so presence cannot be checked at store time; the executor
 * renders `{{ environment.* }}` per environment, then this rejects a render that
 * collapsed to empty/whitespace (e.g. an env-less run). An empty host is a
 * config error that prevents the RPC from running - transport-failure semantics
 * - not a "healthy" result.
 */
const renderedRequiredSchema = z.string().trim().min(1);

/**
 * Per-run result metadata.
 */
const grpcResultSchema = healthResultSchema({
  // Canonical availability signal for this strategy. A confirmation window
  // debounces single-sample connection flaps so a transient blip does not page.
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
    "x-chart-true-label": "connected",
    "x-chart-false-label": "disconnected",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
    "x-chart-good-direction": "up",
    "x-chart-priority": 20,
  }),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Response time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  // Informational echo of the gRPC status enum. Availability is already
  // captured by the `connected` boolean (dominance), so anomaly on the raw
  // status text only adds a redundant, noisy categorical signal. Disabled by
  // default; still chartable and opt-in.
  status: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Status",
    "x-anomaly-enabled": false,
    "x-chart-priority": 20,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type GrpcResult = z.infer<typeof grpcResultSchema>;

/** Aggregated field definitions for bucket merging */
const grpcAggregatedFields = {
  avgResponseTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg response time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    // A success rate is only a problem when it drops, so alert lower-is-better
    // with a few-percent absolute floor to ignore tiny dips below baseline.
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
  // Raw counters scale with how many runs landed in a bucket, so a baseline
  // over them tracks sampling cadence rather than a real problem. The same
  // signal is already expressed as a stable percentage by `successRate`, so
  // these are disabled by default to avoid alert fatigue. Still chartable.
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-anomaly-enabled": false,
    "x-chart-good-direction": "down",
    "x-chart-priority": 90,
  }),
  servingCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Serving",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
};

type GrpcAggregatedResult = InferAggregatedResult<typeof grpcAggregatedFields>;

// ============================================================================
// GRPC CLIENT INTERFACE (for testability)
// ============================================================================

export interface GrpcHealthClient {
  check(options: {
    host: string;
    port: number;
    service: string;
    useTls: boolean;
    /** Trusted CA list (system roots + Trusted certificates) for TLS. */
    ca?: string[];
    timeout: number;
  }): Promise<{ status: GrpcHealthStatusType }>;
}

/** gRPC channel credentials: insecure, TLS with default roots, or with `ca`. */
export function buildGrpcCredentials({
  useTls,
  ca,
}: {
  useTls: boolean;
  ca?: string[] | undefined;
}): grpc.ChannelCredentials {
  if (!useTls) return grpc.credentials.createInsecure();
  return ca === undefined
    ? grpc.credentials.createSsl()
    : grpc.credentials.createSsl(Buffer.from(ca.join("\n")));
}

/** `host:port`, with an IPv6 address in brackets (grpc needs them). */
export function formatGrpcAddress({
  host,
  port,
}: {
  host: string;
  port: number;
}): string {
  const bare = host.replaceAll(/^\[|\]$/g, "");
  return isIPv6(bare) ? `[${bare}]:${port}` : `${bare}:${port}`;
}

/** Does an egress proxy of the process stand between us and `authority`? */
function isProxied({ authority }: { authority: string }): boolean {
  const { proxy } = resolveEgressProxy({
    url: new URL(`https://${authority}`),
    proxyUrl: undefined,
    noProxy: undefined,
  });
  return proxy !== undefined;
}

/**
 * Behind a proxy the channel dials the name and the proxy resolves it. The
 * guard still refuses what resolves here to a denied address; a name this host
 * cannot look up is the proxy's to resolve.
 */
async function checkProxiedHost(host: string): Promise<void> {
  try {
    await resolveAndValidateAddresses({
      host,
      denyCidrs: LINK_LOCAL_AND_METADATA_CIDRS,
      skipDenied: true,
    });
  } catch (error) {
    if (error instanceof SsrfBlockedError) throw error;
  }
}

interface GrpcChannelTarget {
  address: string;
  options: grpc.ChannelOptions;
}

/**
 * Where the channel connects: the checked address `ip`, with the configured
 * name as `:authority` and as the TLS server name. Behind an egress proxy the
 * proxy resolves the name, so it is passed on unchanged.
 */
export function grpcChannelTarget({
  host,
  port,
  ip,
  useTls,
}: {
  host: string;
  port: number;
  ip: string;
  useTls: boolean;
}): GrpcChannelTarget {
  const authority = formatGrpcAddress({ host, port });
  if (isProxied({ authority })) return { address: authority, options: {} };
  const name = tlsServerName(host);
  return {
    address: formatGrpcAddress({ host: ip, port }),
    options: {
      "grpc.enable_http_proxy": 0,
      "grpc.default_authority": authority,
      ...(useTls && name !== undefined
        ? { "grpc.ssl_target_name_override": name }
        : {}),
    },
  };
}

// Default client using @grpc/grpc-js
export const defaultGrpcClient: GrpcHealthClient = {
  check(options) {
    const dial = (channel: GrpcChannelTarget) =>
      new Promise<{ status: GrpcHealthStatusType }>((resolve, reject) => {
      const credentials = buildGrpcCredentials({
        useTls: options.useTls,
        ca: options.ca,
      });

      const client = new grpc.Client(
        channel.address,
        credentials,
        channel.options,
      );

      // Use the standard gRPC Health Checking Protocol
      const healthCheckPath = "/grpc.health.v1.Health/Check";

      // Real protobuf wire format (see health-wire.ts): a standard health
      // server cannot parse anything else.
      const methodDefinition: grpc.MethodDefinition<
        { service: string },
        { status: number }
      > = {
        path: healthCheckPath,
        requestStream: false,
        responseStream: false,
        requestSerialize: (message: { service: string }) =>
          encodeHealthRequest(message),
        requestDeserialize: () => {
          throw new Error("The health client never receives requests");
        },
        responseSerialize: () => {
          throw new Error("The health client never sends responses");
        },
        responseDeserialize: (data: Buffer) => decodeHealthResponse({ data }),
      };

      const deadline = new Date(Date.now() + options.timeout);

      client.makeUnaryRequest(
        methodDefinition.path,
        methodDefinition.requestSerialize,
        methodDefinition.responseDeserialize,
        { service: options.service },
        { deadline },
        (error, response) => {
          client.close();

          // The health protocol answers an unknown service with gRPC status
          // NOT_FOUND: a completed RPC, reported as SERVICE_UNKNOWN (an
          // assertable status), not a transport failure.
          if (error?.code === grpc.status.NOT_FOUND) {
            resolve({ status: "SERVICE_UNKNOWN" });
            return;
          }
          if (error) {
            reject(error);
            return;
          }

          // Map status codes to enum values
          const statusMap: Record<number, GrpcHealthStatusType> = {
            0: "UNKNOWN",
            1: "SERVING",
            2: "NOT_SERVING",
            3: "SERVICE_UNKNOWN",
          };

          resolve({
            status: statusMap[response?.status ?? 0] ?? "UNKNOWN",
          });
        },
      );
      });
    if (isProxied({ authority: formatGrpcAddress(options) })) {
      const channel = grpcChannelTarget({ ...options, ip: options.host });
      return checkProxiedHost(options.host).then(() => dial(channel));
    }
    // Resolved and checked once; the channel dials that address.
    return withGuardedAddress({
      host: options.host,
      attempt: ({ ip }) => dial(grpcChannelTarget({ ...options, ip })),
      // grpc reports an unreachable address as UNAVAILABLE, not a socket code.
      isUnreachable: (error) =>
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === grpc.status.UNAVAILABLE,
    });
  },
};

// ============================================================================
// STRATEGY
// ============================================================================

export class GrpcHealthCheckStrategy extends HealthCheckStrategyBase<
  GrpcConfig,
  GrpcTransportClient,
  GrpcResult,
  typeof grpcAggregatedFields
> {
  id = "grpc";
  transport = grpcTransportPlugin;
  label = "gRPC";
  description =
    "Ask a gRPC server for its health using the standard gRPC health protocol";
  category = StrategyCategory.APPLICATION;
  connectionIsTheCheck = false;
  example = "the health of a service";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "grpc",
      label: "gRPC service",
      description: "Call the standard gRPC health service.",
      icon: "Radio",
      collectors: [{ collectorId: "healthcheck-grpc.health" }],
    },
  ];

  private grpcClient: GrpcHealthClient;

  constructor(grpcClient: GrpcHealthClient = defaultGrpcClient) {
    super();
    this.grpcClient = grpcClient;
  }

  config: Versioned<GrpcConfig> = new Versioned({
    version: 3, // v3 adds trustCheckstackCertificates
    schema: grpcConfigSchema,
    migrations: migrationChain<z.input<typeof grpcConfigSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no config changes)",
        migrate: (data) => data,
      })
      .step({
        fromVersion: 2,
        toVersion: 3,
        description:
          "Add trustCheckstackCertificates (enabled for existing checks)",
        // IDEMPOTENT: an explicit choice is kept; only a missing field is set.
        migrate: (data) => withTrustCheckstackCertificates(data),
      }),
  });

  result: Versioned<GrpcResult> = new Versioned({
    version: 2,
    schema: grpcResultSchema,
    migrations: migrationChain<z.input<typeof grpcResultSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no result changes)",
        migrate: (data) => data,
      }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: grpcAggregatedFields,
  });

  mergeResult(
    { existing, run }: { existing: GrpcAggregatedResult | undefined; run: HealthCheckRunForAggregation<GrpcResult> },
  ): GrpcAggregatedResult {
    const metadata = run.metadata;

    const avgResponseTime = mergeAverage(
      { existing: existing?.avgResponseTime, value: metadata?.responseTimeMs },
    );

    const isSuccess = metadata?.status === "SERVING";
    const successRate = mergeRate({ existing: existing?.successRate, success: isSuccess });

    const hasError = metadata?.error !== undefined;
    const errorCount = mergeCounter({ existing: existing?.errorCount, increment: hasError });

    const servingCount = mergeCounter({ existing: existing?.servingCount, increment: isSuccess });

    return { avgResponseTime, successRate, errorCount, servingCount };
  }

  protected async connect(
    { config: validatedConfig }: { config: GrpcConfig },
  ): Promise<ConnectedClient<GrpcTransportClient>> {
    // Post-render guard: `host` is a templatable string, so `.min(1)` cannot run
    // at store time. The executor has already rendered `{{ environment.* }}`
    // into `config.host`; reject a render that collapsed to empty here so the
    // run fails clearly instead of dialing an empty host.
    const host = renderedRequiredSchema.safeParse(validatedConfig.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(validatedConfig.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }

    // The gRPC client is per-request: the channel connect, optional TLS
    // handshake, and unary RPC all happen inside a single makeUnaryRequest in
    // exec, so the only phase we can measure accurately is the full round-trip.
    // We map that to processingMs and deliberately omit connectMs/tlsMs rather
    // than fabricate a split we cannot observe (last-request-wins).
    const timings: TransportTimings = {};

    const client: GrpcTransportClient = {
      exec: async (request: GrpcHealthRequest): Promise<GrpcHealthResponse> => {
        const start = performance.now();
        try {
          const result = await this.grpcClient.check({
            host: host.data,
            port: validatedConfig.port,
            service: request.service,
            useTls: validatedConfig.useTls,
            // Read per RPC (never cached) so a certificate added in the UI
            // applies without a restart.
            ...(validatedConfig.useTls
              ? await (async () => {
                  const ca = await resolveOutboundCaIf({
                    trust: validatedConfig.trustCheckstackCertificates,
                  });
                  return ca === undefined ? {} : { ca };
                })()
              : {}),
            timeout: validatedConfig.timeout,
          });
          timings.processingMs = Math.max(
            0,
            Math.round(performance.now() - start),
          );
          return { status: result.status };
        } catch (error_) {
          // A failed RPC still consumed time; record it so a slow-then-failing
          // server still surfaces a processing phase.
          timings.processingMs = Math.max(
            0,
            Math.round(performance.now() - start),
          );
          const error = extractErrorMessage(error_);
          return { status: "UNKNOWN", error };
        }
      },
    };

    return {
      client,
      timings,
      close: async () => {
        // gRPC client is per-request, nothing to close
      },
    };
  }
}
