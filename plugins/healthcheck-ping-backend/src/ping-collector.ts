import { z } from "zod";
import { defineCollectorResult, field } from "@checkstack/common";
import {
  Versioned,
  configString,
  MAX_HOSTNAME_CHARS,
  MAX_TIMEOUT_MS,
} from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  VersionedAggregated,
  aggregatedAverage,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import {
  pingTransportPlugin,
  type PingTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const pingConfigSchema = z.object({
  // Templatable: supports `{{ environment.host }}` so one config covers N
  // environments. `.min(1)` still guards the STORED value (a `{{ }}` template is
  // non-empty); the CONCRETE rendered host is re-checked POST-RENDER in
  // `execute` because an empty render must not run as a successful probe.
  host: configString({ "x-templatable": true })
    .min(1)
    .max(MAX_HOSTNAME_CHARS)
    .describe(
      "Hostname or IP address to ping. Supports templating, e.g. {{ environment.host }}",
    ),
  count: z
    .number()
    .int()
    .min(1)
    .max(10)
    .default(3)
    .describe(
      "Number of ping packets to send",
    )
    .meta({ title: "Packets" }),
  ipVersion: field
    .enum(["auto", "4", "6"], {
      label: "IP version",
      description:
        "Address family (default auto). Auto pings IPv6 literals over IPv6 and lets the system choose for hostnames.",
      labels: {
        auto: { label: "Automatic", description: "IPv6 for an IPv6 address, the system's choice for a hostname" },
        "4": { label: "IPv4", description: "Force IPv4" },
        "6": { label: "IPv6", description: "Force IPv6" },
      },
    })
    .optional(),
  timeout: z
    .number()
    .int()
    .min(100)
    .max(MAX_TIMEOUT_MS)
    .default(5000)
    .describe(
      "How long to wait for the replies, in milliseconds (100 to 600000)",
    )
    .meta({ title: "Ping timeout" }),
});

export type PingConfig = z.infer<typeof pingConfigSchema>;

/**
 * Post-render validator for the rendered `host`. An empty render (e.g. an
 * env-less run resolving `{{ environment.host }}` to "") is a config error that
 * prevents the probe - transport-failure semantics - not a healthy empty ping.
 *
 * A host starting with `-` is rejected too: the host is passed to the `ping`
 * binary as a positional argument, so `-f`, `-s 65000`, ... would be parsed as
 * an OPTION (argument injection). No valid hostname or IP literal starts with
 * `-`, so this never rejects a legitimate target.
 */
const renderedHostSchema = z
  .string()
  .trim()
  .min(1, { message: "empty" })
  .refine((host) => !host.startsWith("-"), { message: "leading-dash" });

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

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
});

export type PingResult = z.infer<typeof pingResultSchema>;

// Aggregated result fields definition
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
};

// Type inferred from field definitions
export type PingAggregatedResult = InferAggregatedResult<
  typeof pingAggregatedFields
>;

// ============================================================================
// PING COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const pingResultContract = defineCollectorResult({
  schema: pingResultSchema,
  assertable: {
    packetsSent: { label: "Packets sent", symptom: "sent an unexpected number of packets", kind: "number" },
    packetsReceived: { label: "Packets received", symptom: "received fewer replies than expected", kind: "number" },
    packetLoss: { label: "Packet loss", symptom: "lost packets", kind: "percent", unit: "%" },
    minLatency: { label: "Minimum latency", symptom: "had high latency", kind: "duration", unit: "ms" },
    avgLatency: { label: "Average latency", symptom: "had high latency", kind: "duration", unit: "ms" },
    maxLatency: { label: "Maximum latency", symptom: "had high latency", kind: "duration", unit: "ms" },
  },
  defaults: [
    { field: "packetLoss", operator: "lessThan", value: 100, expectedType: "number" },
    { field: "packetLoss", operator: "lessThanOrEqual", value: 20, expectedType: "number", severity: "degraded" },
  ],
});

/**
 * Built-in Ping collector.
 * Performs ICMP ping and checks latency.
 */
export class PingCollector implements CollectorStrategy<
  PingTransportClient,
  PingConfig,
  PingResult,
  typeof pingAggregatedFields
> {
  id = "ping";
  label = "ICMP ping";
  instanceNoun = { singular: "ping", plural: "pings" };
  description = "Ping a host and check latency";

  supportedPlugins = [pingTransportPlugin];

  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: PingConfig | undefined;
    result: PingResult | undefined;
  }): string | undefined {
    return config?.host ? `Ping ${config.host}` : undefined;
  }

  config = new Versioned({ version: 1, schema: pingConfigSchema });
  result = new Versioned({ version: 1, schema: pingResultSchema });
  resultContract = pingResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: pingAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: PingConfig;
    client: PingTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<PingResult>> {
    // Post-render guard: `host` is a templatable string, so the concrete value
    // is re-validated here after the executor rendered `{{ environment.* }}`.
    // An empty render is a config error - fail as a transport failure rather
    // than spawning a ping against an empty host.
    const host = renderedHostSchema.safeParse(config.host);
    if (!host.success && host.error.issues[0]?.message === "leading-dash") {
      return {
        result: { packetsSent: 0, packetsReceived: 0, packetLoss: 100 },
        error:
          `Invalid host ${JSON.stringify(config.host)}: a host must not start ` +
          `with "-".`,
      };
    }
    if (!host.success) {
      return {
        result: {
          packetsSent: 0,
          packetsReceived: 0,
          // No packet could reach an empty host: report total loss. The run is
          // already short-circuited to unhealthy by the `error` below.
          packetLoss: 100,
        },
        error:
          `Rendered host is empty: ${JSON.stringify(config.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      };
    }

    const response = await client.exec({
      host: host.data,
      count: config.count,
      timeout: config.timeout,
      ipVersion: config.ipVersion,
    });

    return {
      result: {
        packetsSent: response.packetsSent,
        packetsReceived: response.packetsReceived,
        packetLoss: response.packetLoss,
        minLatency: response.minLatency,
        avgLatency: response.avgLatency,
        maxLatency: response.maxLatency,
      },
      error: response.error,
    };
  }

  mergeResult(
    { existing, run }: { existing: PingAggregatedResult | undefined; run: HealthCheckRunForAggregation<PingResult> },
  ): PingAggregatedResult {
    const metadata = run.metadata;

    return {
      avgPacketLoss: mergeAverage(
        { existing: existing?.avgPacketLoss, value: metadata?.packetLoss },
      ),
      avgLatency: mergeAverage({ existing: existing?.avgLatency, value: metadata?.avgLatency }),
    };
  }
}
