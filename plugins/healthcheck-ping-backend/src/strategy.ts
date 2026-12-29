import { z } from "zod";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  aggregatedCounter,
  mergeAverage,
  mergeCounter,
  mergeMinMax,
  type ConnectedClient,
  type InferAggregatedResult,
  baseStrategyConfigSchema,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultSchema,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  pingTransportPlugin,
  type PingTransportClient,
  type PingRequest,
  type PingResult as PingResultType,
} from "./transport-client";
import {
  extractErrorMessage,
  Versioned,
  migrationChain,
} from "@checkstack/common";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Configuration schema for Ping health checks.
 * Global defaults only - action params moved to PingCollector.
 */
export const pingConfigSchema = baseStrategyConfigSchema.extend({});

export type PingConfig = z.infer<typeof pingConfigSchema>;

// The migrate input is `unknown` per the versioning chain, so narrowing is
// done with `typeof`/`in` guards (no casts).

/** Type guard: the migrate input is a plain object whose keys can be probed. */
function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === "object" && data !== null;
}

/** A genuine v1 config blob: still carries `host` / `count`. */
type PingConfigV1 = Record<string, unknown> &
  ({ host: unknown } | { count: unknown });

/** The stored v1 config: a genuine v1 blob or one already in the v2 shape. */
type PingConfigStoredV1 = PingConfigV1 | z.input<typeof pingConfigSchema>;

function isPingConfigV1(data: PingConfigStoredV1): data is PingConfigV1 {
  return isRecord(data) && ("host" in data || "count" in data);
}

/** Read a numeric `timeout` field from a legacy/current config blob. */
function readTimeout(data: unknown): number | undefined {
  if (!isRecord(data)) return undefined;
  const value = data.timeout;
  return typeof value === "number" ? value : undefined;
}

/**
 * Per-run result metadata.
 */
const pingResultSchema = healthResultSchema({
  // Echo of the configured probe count (`count`). A baseline over a near
  // constant is meaningless, so anomaly detection is off by default. Still
  // chartable; opt in if a probe count genuinely varies.
  packetsSent: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Packets sent",
    "x-chart-priority": 90,
    "x-anomaly-enabled": false,
  }),
  // Absolute twin of packetLoss. The percent form (packetLoss) is the better
  // signal because it is config independent, so this absolute count is off by
  // default to avoid duplicate, drift-prone alerts.
  packetsReceived: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Packets received",
    "x-chart-priority": 90,
    "x-anomaly-enabled": false,
  }),
  // Primary saturation signal: packet loss as a percent. Confirmation window
  // debounces single-sample blips; a few-percent absolute floor keeps tiny
  // jitter from alerting.
  packetLoss: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Packet loss",
    "x-chart-unit": "%",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
  // Min latency barely moves and is the least operationally meaningful of the
  // three latency stats, so it is off by default. avgLatency is the kept signal.
  minLatency: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Min latency",
    "x-chart-unit": "ms",
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }).optional(),
  // Representative latency signal. Wider band plus a confirmation window and
  // both floors so fast endpoints do not alert on small jitter.
  avgLatency: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Avg latency",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }).optional(),
  // Max latency is the spikiest of the three stats (single slow packet drives
  // it) and is a frequent false-positive source, so it is off by default.
  maxLatency: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Max latency",
    "x-chart-unit": "ms",
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }).optional(),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type PingResult = z.infer<typeof pingResultSchema>;

/** Aggregated field definitions for bucket merging */
const pingAggregatedFields = {
  avgPacketLoss: aggregatedAverage({
    "x-chart-type": "gauge",
    "x-chart-label": "Avg packet loss",
    "x-chart-unit": "%",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
  avgLatency: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg latency",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  // Bucket max of per-run max latency: doubly spiky (max of maxes), so it is
  // off by default to avoid alert fatigue. Still chartable.
  maxLatency: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max latency",
    "x-chart-unit": "ms",
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  // Count of runs in the bucket that errored. Clear direction and a meaningful
  // distribution, kept enabled with a confirmation window and a small absolute
  // floor so a single transient error does not alert.
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 40,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
};

type PingAggregatedResult = InferAggregatedResult<typeof pingAggregatedFields>;

// ============================================================================
// STRATEGY
// ============================================================================

/**
 * Arguments for the system `ping` binary. `-W` (per-reply wait) is in SECONDS
 * on Linux (iputils) but in MILLISECONDS on macOS/BSD, so the configured
 * timeout is converted per platform; passing seconds to macOS would wait only
 * a few milliseconds and report a healthy remote host as 100% packet loss.
 */
export type PingIpVersion = "auto" | "4" | "6";

export function buildPingArgs({
  platform,
  host,
  count,
  timeoutMs,
  ipVersion = "auto",
}: {
  platform: NodeJS.Platform;
  host: string;
  count: number;
  timeoutMs: number;
  ipVersion?: PingIpVersion;
}): string[] {
  const family = resolvePingIpVersion({ host, ipVersion });
  const wait =
    platform === "darwin" ? timeoutMs : Math.ceil(timeoutMs / 1000);
  if (platform === "darwin") {
    // macOS `ping6` has no per-reply wait flag (and rejects `-W`): the runner
    // bounds it with an overall deadline instead. macOS `ping` is IPv4-only.
    return family === "6"
      ? ["-c", String(count), host]
      : ["-c", String(count), "-W", String(wait), host];
  }
  const familyFlag = family === "auto" ? [] : [`-${family}`];
  return [...familyFlag, "-c", String(count), "-W", String(wait), host];
}

/**
 * The effective address family. `auto` follows the host: an IPv6 literal (it
 * contains a colon) is pinged over IPv6, everything else lets the system
 * `ping` pick (hostnames keep the platform's own resolution behavior).
 */
export function resolvePingIpVersion({
  host,
  ipVersion,
}: {
  host: string;
  ipVersion: PingIpVersion;
}): "4" | "6" | "auto" {
  if (ipVersion === "4" || ipVersion === "6") return ipVersion;
  return host.includes(":") ? "6" : "auto";
}

/**
 * The executable for the effective family. macOS has no `ping -6`: IPv6 goes
 * through the separate `ping6` binary there. Linux (iputils and busybox) take
 * `-6` on the normal `ping`.
 */
export function pingExecutable({
  platform,
  host,
  ipVersion,
}: {
  platform: NodeJS.Platform;
  host: string;
  ipVersion: PingIpVersion;
}): string {
  return platform === "darwin" &&
    resolvePingIpVersion({ host, ipVersion }) === "6"
    ? "ping6"
    : "ping";
}

export class PingHealthCheckStrategy extends HealthCheckStrategyBase<
  PingConfig,
  PingTransportClient,
  PingResult,
  typeof pingAggregatedFields
> {
  id = "ping";
  transport = pingTransportPlugin;
  label = "Ping";
  description = "Ping a host (ICMP) to check it is reachable and how fast it answers";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = false;
  example = "a host to ping";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "ping",
      label: "Ping",
      description: "Ping a host and check packet loss and latency.",
      icon: "Activity",
      collectors: [{ collectorId: "healthcheck-ping.ping" }],
    },
  ];

  config: Versioned<PingConfig> = new Versioned({
    version: 2,
    schema: pingConfigSchema,
    migrations: migrationChain<PingConfigStoredV1>({
      examples: [{ host: "10.0.0.1", count: 3, timeout: 5000 }],
    }).step({
      fromVersion: 1,
      toVersion: 2,
      description: "Remove host/count (moved to PingCollector)",
      // IDEMPOTENT: only a genuine v1 blob still carries host/count. An
      // already-v2 blob (just `{ timeout }`) passes through untouched.
      migrate: (data) => {
        if (isPingConfigV1(data)) {
          return { timeout: readTimeout(data) };
        }
        return data;
      },
    }),
  });

  result: Versioned<PingResult> = new Versioned({
    version: 2,
    schema: pingResultSchema,
    migrations: migrationChain<z.input<typeof pingResultSchema>>().step({
      fromVersion: 1,
      toVersion: 2,
      description: "Migrate to createClient pattern (no result changes)",
      migrate: (data) => data,
    }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: pingAggregatedFields,
  });

  mergeResult(
    { existing, run }: { existing: PingAggregatedResult | undefined; run: HealthCheckRunForAggregation<PingResult> },
  ): PingAggregatedResult {
    const metadata = run.metadata;

    const avgPacketLoss = mergeAverage(
      { existing: existing?.avgPacketLoss, value: metadata?.packetLoss },
    );

    const avgLatency = mergeAverage({ existing: existing?.avgLatency, value: metadata?.avgLatency });

    const maxLatency = mergeMinMax({ existing: existing?.maxLatency, value: metadata?.maxLatency });

    const hasError = metadata?.error !== undefined;
    const errorCount = mergeCounter({ existing: existing?.errorCount, increment: hasError });

    return { avgPacketLoss, avgLatency, maxLatency, errorCount };
  }

  protected async connect(
    { config: validatedConfig }: { config: PingConfig },
  ): Promise<ConnectedClient<PingTransportClient>> {
    const client: PingTransportClient = {
      exec: async (request: PingRequest): Promise<PingResultType> => {
        return this.runPing({
          host: request.host,
          count: request.count,
          timeout: request.timeout ?? validatedConfig.timeout,
          ipVersion: request.ipVersion ?? "auto",
        });
      },
    };

    return {
      client,
      close: async () => {
        // Ping is stateless, nothing to close
      },
    };
  }

  private async runPing({
    host,
    count,
    timeout,
    ipVersion,
  }: {
    host: string;
    count: number;
    timeout: number;
    ipVersion: PingIpVersion;
  }): Promise<PingResultType> {
    // Defense in depth against argument injection: the host is a POSITIONAL
    // argument to `ping`, so a value starting with `-` would be parsed as an
    // option. The collector already rejects it post-render; never spawn it.
    if (host.trim().startsWith("-")) {
      return {
        packetsSent: 0,
        packetsReceived: 0,
        packetLoss: 100,
        error: `Invalid host ${JSON.stringify(host)}: a host must not start with "-".`,
      };
    }

    const args = buildPingArgs({
      platform: process.platform,
      host,
      count,
      timeoutMs: timeout,
      ipVersion,
    });
    const executable = pingExecutable({
      platform: process.platform,
      host,
      ipVersion,
    });

    try {
      const proc = Bun.spawn({
        cmd: [executable, ...args],
        stdout: "pipe",
        stderr: "pipe",
        env: {
          // SECURITY: Only pass necessary env vars to subprocess
          PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/sbin:/sbin",
          HOME: process.env.HOME ?? "/tmp",
          LANG: process.env.LANG ?? "en_US.UTF-8",
        },
      });

      // Bound the whole run. The system `ping` already honors the per-reply
      // wait, but macOS `ping6` has no such flag. SIGINT makes ping print the
      // statistics it collected so far instead of dying silently.
      const deadline = setTimeout(
        () => proc.kill("SIGINT"),
        timeout * count + 2000,
      );
      let output: string;
      let exitCode: number;
      try {
        output = await new Response(proc.stdout).text();
        exitCode = await proc.exited;
      } finally {
        clearTimeout(deadline);
      }

      return this.parsePingOutput(output, count, exitCode);
    } catch (error_) {
      const error = extractErrorMessage(error_);
      return {
        packetsSent: count,
        packetsReceived: 0,
        packetLoss: 100,
        error,
      };
    }
  }

  private parsePingOutput(
    output: string,
    expectedCount: number,
    _exitCode: number,
  ): PingResultType {
    // Parse packet statistics
    const statsMatch = output.match(
      // `(?<!\d)`: the count starts at the start of its digit run (a start
      // inside the run fails exactly when the run's own start does).
      /(?<!\d)(\d+) packets transmitted, (\d+) (?:packets )?received/,
    );
    const packetsSent = statsMatch
      ? Number.parseInt(statsMatch[1], 10)
      : expectedCount;
    const packetsReceived = statsMatch ? Number.parseInt(statsMatch[2], 10) : 0;
    const packetLoss =
      packetsSent > 0
        ? Math.round(((packetsSent - packetsReceived) / packetsSent) * 100)
        : 100;

    // Parse latency statistics (format varies by OS)
    // macOS: round-trip min/avg/max/stddev = 0.043/0.059/0.082/0.016 ms
    // Linux: rtt min/avg/max/mdev = 0.039/0.049/0.064/0.009 ms
    // BusyBox (Alpine): round-trip min/avg/max = 0.053/0.066/0.081 ms
    const latencyMatch = output.match(
      /(?:round-trip|rtt) min\/avg\/max(?:\/(?:std-dev|stddev|mdev))? = ([\d.]+)\/([\d.]+)\/([\d.]+)/,
    );

    let minLatency: number | undefined;
    let avgLatency: number | undefined;
    let maxLatency: number | undefined;

    if (latencyMatch) {
      minLatency = Number.parseFloat(latencyMatch[1]);
      avgLatency = Number.parseFloat(latencyMatch[2]);
      maxLatency = Number.parseFloat(latencyMatch[3]);
    }

    return {
      packetsSent,
      packetsReceived,
      packetLoss,
      minLatency,
      avgLatency,
      maxLatency,
      ...(packetLoss === 100 && {
        error: "Host unreachable or 100% packet loss",
      }),
    };
  }
}
