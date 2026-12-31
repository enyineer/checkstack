import { z } from "zod";
import { MAX_HOSTNAME_CHARS } from "@checkstack/backend-api";
import { Versioned, configString, migrationChain } from "@checkstack/common";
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
import {
  tcpTransportPlugin,
  type TcpTransportClient,
  type TcpConnectRequest,
  type TcpConnectResult,
} from "./transport-client";
import { withGuardedAddress } from "@checkstack/net-probe-utils";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Configuration schema for TCP health checks.
 * Connection-only parameters - action params moved to BannerCollector.
 */
export const tcpConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable: supports `{{ environment.host }}` etc. so one config covers N
  // environments. Presence is enforced POST-RENDER in `createClient` (an empty
  // render must not silently connect to an empty host).
  host: configString({ "x-templatable": true, "x-placeholder": "server.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: z.number().int().min(1).max(65_535).describe("TCP port number"),
});

/**
 * Post-render validator for the connection `host`. The stored value is a plain
 * templatable string, so presence cannot be checked at store time; the executor
 * renders `{{ environment.* }}` per environment, then this rejects a render that
 * collapsed to empty/whitespace (e.g. an env-less run). An empty host is a
 * config error that prevents the probe from running - transport-failure
 * semantics - not a "healthy" result.
 */
const renderedHostSchema = z.string().trim().min(1);

export type TcpConfig = z.infer<typeof tcpConfigSchema>;

/**
 * The stored v1 config: the v1 schema enforced `host`/`port` at write time and
 * carried the `readBanner` flag that moved to BannerCollector. A row already
 * in the v2 shape simply has no `readBanner`.
 */
type TcpConfigStoredV1 = z.input<typeof tcpConfigSchema> & {
  readBanner?: unknown;
};

/**
 * Per-run result metadata.
 */
const tcpResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
    "x-chart-true-label": "connected",
    "x-chart-false-label": "disconnected",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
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
  banner: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Banner",
    "x-anomaly-enabled": false,
  }).optional(),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type TcpResult = z.infer<typeof tcpResultSchema>;

/** Aggregated field definitions for bucket merging */
const tcpAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Latency aggregate: widen the band and require practical-significance
    // floors so fast endpoints do not alert on small jitter.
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
    "x-anomaly-direction": "higher-is-better",
    // Availability is the primary, real signal. Debounce so a single
    // transient failed bucket does not alert.
    "x-anomaly-confirmation-window": 3,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    // Raw per-bucket error count scales with how many runs land in a bucket,
    // so it has no stable baseline and is fully redundant with successRate
    // (which already captures the same failures as a rate). Charting stays
    // available; alerting is owned by successRate to avoid duplicate, noisy
    // alerts on the same failures.
    "x-anomaly-enabled": false,
    "x-chart-good-direction": "down",
    "x-chart-priority": 90,
  }),
};

type TcpAggregatedResult = InferAggregatedResult<typeof tcpAggregatedFields>;

// ============================================================================
// SOCKET INTERFACE (for testability)
// ============================================================================

export interface TcpSocket {
  connect(options: { host: string; port: number }): Promise<void>;
  read(timeout: number): Promise<string | undefined>;
  close(): void;
}

export type SocketFactory = () => TcpSocket;

/** The most of a server's data a banner check keeps. */
export const MAX_BANNER_CHARS = 1024 * 1024;

/**
 * Default factory using Bun.connect.
 *
 * A refused / unreachable connection surfaces in Bun as a REJECTION of the
 * promise returned by `Bun.connect(...)` (and via the `connectError` handler),
 * NOT via the `socket.error` handler. That promise MUST be observed: leaving it
 * floating turned every refused TCP probe into an unhandled rejection that
 * crashed the whole backend process. All three failure channels funnel into a
 * single settle-once `reject`, so `connect` fails cleanly and the run is
 * reported as a transport failure.
 */
export const defaultSocketFactory: SocketFactory = () => {
  let connectedSocket: Awaited<ReturnType<typeof Bun.connect>> | undefined;
  let dataBuffer = "";

  return {
    async connect(options: { host: string; port: number }): Promise<void> {
      const dial = (ip: string) =>
        new Promise<void>((resolve, reject) => {
        let settled = false;
        const succeed = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const fail = (error: unknown) => {
          if (settled) return;
          settled = true;
          reject(error);
        };

        try {
          Bun.connect({
            hostname: ip,
            port: options.port,
            socket: {
              open(sock) {
                connectedSocket = sock;
                succeed();
              },
              data(sock, data) {
                if (dataBuffer.length >= MAX_BANNER_CHARS) return;
                dataBuffer = (dataBuffer + data.toString()).slice(
                  0,
                  MAX_BANNER_CHARS,
                );
                // Enough for any banner: hang up so the server stops sending.
                if (dataBuffer.length >= MAX_BANNER_CHARS) sock.terminate();
              },
              error(_sock, error) {
                fail(error);
              },
              connectError(_sock, error) {
                fail(error);
              },
              close() {
                // Connection closed
              },
            },
          }).catch(fail);
        } catch (error) {
          // Synchronous throw (e.g. invalid arguments).
          fail(error);
        }
      });
      // Resolved and checked once; the socket dials that address.
      return withGuardedAddress({
        host: options.host,
        attempt: ({ ip }) => dial(ip),
      });
    },
    async read(timeout: number): Promise<string | undefined> {
      return new Promise((resolve) => {
        const start = Date.now();
        const check = () => {
          if (dataBuffer.length > 0) {
            resolve(dataBuffer);
          } else if (Date.now() - start > timeout) {
            // eslint-disable-next-line unicorn/no-useless-undefined
            resolve(undefined);
          } else {
            setTimeout(check, 50);
          }
        };
        check();
      });
    },
    close(): void {
      connectedSocket?.end();
    },
  };
};

// ============================================================================
// STRATEGY
// ============================================================================

export class TcpHealthCheckStrategy extends HealthCheckStrategyBase<
  TcpConfig,
  TcpTransportClient,
  TcpResult,
  typeof tcpAggregatedFields
> {
  id = "tcp";
  label = "TCP port";
  description = "Check that a TCP port accepts connections, and optionally read its greeting";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = true;
  example = "the greeting of the server";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "port",
      label: "Port",
      description: "Check that a TCP port accepts connections.",
      icon: "Network",
      featuredOrder: 3,
      collectors: [],
    },
  ];

  private socketFactory: SocketFactory;

  transport = tcpTransportPlugin;

  constructor(socketFactory: SocketFactory = defaultSocketFactory) {
    super();
    this.socketFactory = socketFactory;
  }

  config: Versioned<TcpConfig> = new Versioned({
    version: 2,
    schema: tcpConfigSchema,
    migrations: migrationChain<TcpConfigStoredV1>({
      examples: [
        { host: "db.internal", port: 5432, timeout: 5000, readBanner: true },
      ],
    }).step({
      fromVersion: 1,
      toVersion: 2,
      description: "Remove readBanner (moved to BannerCollector)",
      // IDEMPOTENT: only a genuine v1 blob still carries `readBanner`. A v1
      // row that happened to omit `readBanner` already matches the v2 shape
      // (`{ host, port, timeout }`), so passthrough is correct there too.
      // The v2 schema re-validates `host`/`port` after the migration.
      migrate: (data) => {
        if ("readBanner" in data) {
          return { host: data.host, port: data.port, timeout: data.timeout };
        }
        return data;
      },
    }),
  });

  result: Versioned<TcpResult> = new Versioned({
    version: 2,
    schema: tcpResultSchema,
    migrations: migrationChain<z.input<typeof tcpResultSchema>>().step({
      fromVersion: 1,
      toVersion: 2,
      description: "Migrate to createClient pattern (no result changes)",
      migrate: (data) => data,
    }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: tcpAggregatedFields,
  });

  mergeResult(
    { existing, run }: { existing: TcpAggregatedResult | undefined; run: HealthCheckRunForAggregation<TcpResult> },
  ): TcpAggregatedResult {
    const metadata = run.metadata;

    const avgConnectionTime = mergeAverage(
      { existing: existing?.avgConnectionTime, value: metadata?.connectionTimeMs },
    );

    const isSuccess = metadata?.connected ?? false;
    const successRate = mergeRate({ existing: existing?.successRate, success: isSuccess });

    const hasError = metadata?.error !== undefined;
    const errorCount = mergeCounter({ existing: existing?.errorCount, increment: hasError });

    return { avgConnectionTime, successRate, errorCount };
  }

  protected async connect(
    { config: validatedConfig }: { config: TcpConfig },
  ): Promise<ConnectedClient<TcpTransportClient>> {
    // Post-render guard: `host` is a templatable string, so `.min(1)` cannot run
    // at store time. The executor has already rendered `{{ environment.* }}`
    // into `config.host`; reject a render that collapsed to empty here so the
    // run fails clearly instead of attempting an empty connection.
    const host = renderedHostSchema.safeParse(validatedConfig.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(validatedConfig.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }

    const socket = this.socketFactory();

    const connectStart = performance.now();
    await socket.connect({
      host: host.data,
      port: validatedConfig.port,
    });
    // The only meaningful sub-phase for a raw TCP probe is the connect itself.
    const timings: TransportTimings = {
      connectMs: Math.max(0, Math.round(performance.now() - connectStart)),
    };

    const client: TcpTransportClient = {
      async exec(request: TcpConnectRequest): Promise<TcpConnectResult> {
        if (request.type === "read" && request.timeout) {
          const banner = await socket.read(request.timeout);
          return { connected: true, banner };
        }
        return { connected: true };
      },
    };

    return {
      client,
      timings,
      close: async () => socket.close(),
    };
  }
}
