import { tlsServerName, withGuardedAddress } from "@checkstack/net-probe-utils";
import { z } from "zod";
import Redis from "ioredis";
import {
  MAX_HOSTNAME_CHARS,
  MAX_CREDENTIAL_CHARS,
  resolveOutboundCaIf,
  withTrustCheckstackCertificates,
} from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  aggregatedRate,
  aggregatedCounter,
  mergeAverage,
  mergeRate,
  mergeCounter,
  mergeMinMax,
  type ConnectedClient,
  type TransportTimings,
  type InferAggregatedResult,
  allowedHostsConfig,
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
import {
  redisTransportPlugin,
  type RedisTransportClient,
  type RedisCommand,
  type RedisCommandResult,
} from "./transport-client";
import {
  extractErrorMessage,
  Versioned,
  configString,
  secret,
  configNumber,
  configBoolean,
  migrationChain,
} from "@checkstack/common";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Configuration schema for Redis health checks.
 */
export const redisConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable connection field: supports `{{ environment.host }}` etc. so one
  // config covers N environments. Presence is enforced POST-RENDER in
  // `createClient`. `password` stays a secret (never templatable).
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "redis.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(6379)
    .describe("Usually 6379."),
  password: secret({ id: "password" })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe("Leave empty if the server asks for none."),
  database: configNumber({})
    .int()
    .min(0)
    .max(255)
    .default(0)
    .describe("Redis database number (0 to 255)"),
  tls: configBoolean({}).default(false).describe(
      "Connect with TLS (encrypted)",
    )
    .meta({ title: "Use TLS" }),
  trustCheckstackCertificates: configBoolean({})
    .default(true)
    .describe(
      "Also trust the certificates added under Settings > Outbound network > Trusted certificates (only applies when TLS is on). The system root certificates stay trusted.",
    )
    .meta({ title: "Trust Checkstack's certificates" }),
  ...allowedHostsConfig,
});

export type RedisConfig = z.infer<typeof redisConfigSchema>;

/**
 * Post-render validator for the required `host`. The stored value is a plain
 * templatable string, so presence cannot be checked at store time; the executor
 * renders `{{ environment.* }}` per environment, then this rejects a render that
 * collapsed to empty/whitespace. An empty host is a config error that prevents
 * the probe - transport-failure semantics.
 */
const renderedRequiredSchema = z.string().trim().min(1);

/**
 * Per-run result metadata.
 */
const redisResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
    "x-chart-true-label": "connected",
    "x-chart-false-label": "disconnected",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
  }),
  connectionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type RedisResult = z.infer<typeof redisResultSchema>;

/** Aggregated field definitions for bucket merging */
const redisAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Latency: bias toward fewer alerts. Wider band, debounce, and both an
    // absolute floor (tens of ms) and a relative floor so small jitter on a
    // fast connection never alerts.
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  maxConnectionTime: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max connection time",
    "x-chart-unit": "ms",
    // Per-bucket max captures the single worst sample, which spikes
    // run-to-run with no stable baseline. Keep it chartable but do not alert
    // on it: avgConnectionTime already carries the latency signal.
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    // Availability rate: debounce a single bad bucket and require a few
    // percent of real movement before alerting.
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    // Raw error count scales with bucket volume and traffic, so it has no
    // stable baseline. The failure signal is already covered by successRate
    // as a percent, so keep this chartable but off by default.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
};

type RedisAggregatedResult = InferAggregatedResult<
  typeof redisAggregatedFields
>;

// ============================================================================
// REDIS CLIENT INTERFACE (for testability)
// ============================================================================

export interface RedisConnection {
  ping(): Promise<string>;
  info(section: string): Promise<string>;
  get(key: string): Promise<string | undefined>;
  quit(): Promise<string>;
  /** Drop the connection without a goodbye. */
  disconnect(): void;
}

export interface RedisClient {
  connect(config: {
    host: string;
    port: number;
    password?: string;
    db: number;
    tls: boolean;
    /** Trusted CA list (system roots + Trusted certificates) for TLS. */
    ca?: string[];
    connectTimeout: number;
    /** Aborted when the run is over: a pending connect must drop its socket. */
    signal?: AbortSignal;
  }): Promise<RedisConnection>;
}

/** ioredis `tls` option: none when TLS is off, the trusted CA list when set. */
export function buildRedisTlsOptions({
  tls,
  ca,
  host,
}: {
  tls: boolean;
  ca?: string[] | undefined;
  /** The configured name: what the certificate is verified against. */
  host?: string;
}): { ca?: string[]; servername?: string } | undefined {
  if (!tls) return undefined;
  const servername = host === undefined ? undefined : tlsServerName(host);
  return {
    ...(ca === undefined ? {} : { ca }),
    ...(servername === undefined ? {} : { servername }),
  };
}

// Default client using ioredis
const defaultRedisClient: RedisClient = {
  connect(config) {
    return withGuardedAddress({
      host: config.host,
      attempt: ({ ip }) => connectRedis({ config, ip }),
    });
  },
};

/** One connection to the already checked address `ip`. */
async function connectRedis({
  config,
  ip,
}: {
  config: Parameters<RedisClient["connect"]>[0];
  ip: string;
}): Promise<RedisConnection> {
    const redis = new Redis({
      host: ip,
      port: config.port,
      password: config.password,
      db: config.db,
      tls: buildRedisTlsOptions({
        tls: config.tls,
        ca: config.ca,
        host: config.host,
      }),
      connectTimeout: config.connectTimeout,
      // Covers what connectTimeout does not: a server that accepts the
      // connection and then never answers.
      commandTimeout: config.connectTimeout,
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      // One connection per run. A client that reconnects on its own would
      // outlive the run, and pile up while the server is down.
      retryStrategy: () => null,
    });
    // Kept for the client's lifetime: a late error must not go unhandled.
    redis.on("error", () => {});
    const onAbort = () => redis.disconnect();
    config.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      if (config.signal?.aborted) {
        throw new Error("Redis connection aborted (run timed out)");
      }
      await new Promise<void>((resolve, reject) => {
        // The event carries the cause; connect() may only say "closed".
        redis.once("error", reject);
        redis.connect().then(resolve, reject);
      });
    } catch (error) {
      redis.disconnect();
      throw error;
    } finally {
      config.signal?.removeEventListener("abort", onAbort);
    }
    return {
      ping: () => redis.ping(),
      info: (section: string) => redis.info(section),
      get: (key: string) => redis.get(key).then((v) => v ?? undefined),
      quit: () => redis.quit(),
      disconnect: () => redis.disconnect(),
    };
}

// ============================================================================
// STRATEGY
// ============================================================================

export class RedisHealthCheckStrategy extends HealthCheckStrategyBase<
  RedisConfig,
  RedisTransportClient,
  RedisResult,
  typeof redisAggregatedFields
> {
  id = "redis";
  transport = redisTransportPlugin;
  label = "Redis";
  description = "Connect to a Redis server and run a command";
  category = StrategyCategory.DATABASE;
  connectionIsTheCheck = true;
  example = "a command to run";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "redis",
      label: "Redis",
      description: "Connect to Redis and run a command.",
      icon: "Database",
      collectors: [{ collectorId: "healthcheck-redis.command" }],
    },
  ];

  private redisClient: RedisClient;

  constructor(redisClient: RedisClient = defaultRedisClient) {
    super();
    this.redisClient = redisClient;
  }

  config: Versioned<RedisConfig> = new Versioned({
    version: 3, // v3 adds trustCheckstackCertificates
    schema: redisConfigSchema,
    migrations: migrationChain<z.input<typeof redisConfigSchema>>()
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

  result: Versioned<RedisResult> = new Versioned({
    version: 2,
    schema: redisResultSchema,
    migrations: migrationChain<z.input<typeof redisResultSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no result changes)",
        migrate: (data) => data,
      }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: redisAggregatedFields,
  });

  mergeResult(
    { existing, run }: { existing: RedisAggregatedResult | undefined; run: HealthCheckRunForAggregation<RedisResult> },
  ): RedisAggregatedResult {
    const metadata = run.metadata;

    const avgConnectionTime = mergeAverage(
      { existing: existing?.avgConnectionTime, value: metadata?.connectionTimeMs },
    );

    const maxConnectionTime = mergeMinMax(
      { existing: existing?.maxConnectionTime, value: metadata?.connectionTimeMs },
    );

    const isSuccess = metadata?.connected ?? false;
    const successRate = mergeRate({ existing: existing?.successRate, success: isSuccess });

    const hasError = metadata?.error !== undefined;
    const errorCount = mergeCounter({ existing: existing?.errorCount, increment: hasError });

    return { avgConnectionTime, maxConnectionTime, successRate, errorCount };
  }

  protected async connect(
    { config: validatedConfig, signal }: { config: RedisConfig; signal?: AbortSignal },
  ): Promise<ConnectedClient<RedisTransportClient>> {
    // Post-render guard: `host` is a templatable string, so its presence cannot
    // be checked at store time. The executor has already rendered
    // `{{ environment.* }}`; reject a render that collapsed to empty so the run
    // fails clearly instead of attempting an empty connection.
    const host = renderedRequiredSchema.safeParse(validatedConfig.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(validatedConfig.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }

    const connectStart = performance.now();
    const connection = await this.redisClient.connect({
      host: host.data,
      port: validatedConfig.port,
      password: validatedConfig.password,
      db: validatedConfig.database,
      tls: validatedConfig.tls,
      // Read per connection (never cached) so a certificate added in the UI
      // applies without a restart.
      ...(validatedConfig.tls
        ? await (async () => {
            const ca = await resolveOutboundCaIf({
              trust: validatedConfig.trustCheckstackCertificates,
            });
            return ca === undefined ? {} : { ca };
          })()
        : {}),
      connectTimeout: validatedConfig.timeout,
      ...(signal ? { signal } : {}),
    });
    // The executor aborts the signal when the run's hard timeout fires.
    const onAbort = () => connection.disconnect();
    if (signal?.aborted) {
      onAbort();
      throw new Error("Redis connection aborted (run timed out)");
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    // Connect + auth + db select all happen inside the single connect call.
    const timings: TransportTimings = {
      connectMs: Math.max(0, Math.round(performance.now() - connectStart)),
    };

    const client: RedisTransportClient = {
      async exec(command: RedisCommand): Promise<RedisCommandResult> {
        const cmdStart = performance.now();
        try {
          let value: string | undefined;
          switch (command.cmd) {
            case "PING": {
              value = await connection.ping();
              break;
            }
            case "INFO": {
              value = await connection.info(command.args?.[0] ?? "server");
              break;
            }
            case "GET": {
              value = await connection.get(command.args?.[0] ?? "");
              break;
            }
            default: {
              return {
                value: undefined,
                error: `Unsupported command: ${command.cmd}`,
              };
            }
          }
          return { value };
        } catch (error) {
          return {
            value: undefined,
            error: extractErrorMessage(error),
          };
        } finally {
          // Same timings reference returned on the client; last command wins.
          timings.processingMs = Math.max(
            0,
            Math.round(performance.now() - cmdStart),
          );
        }
      },
    };

    return {
      client,
      timings,
      close: async () => {
        signal?.removeEventListener("abort", onAbort);
        void connection
          .quit()
          .catch(() => {
            // Ignore quit errors
          })
          // A server that does not answer QUIT keeps the socket open.
          .finally(() => connection.disconnect());
      },
    };
  }
}
