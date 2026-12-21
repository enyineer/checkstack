import { z } from "zod";
import { field, defineCollectorResult } from "@checkstack/common";
import {
  Versioned,
  configString,
  MAX_VALUE_CHARS,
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
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultBoolean,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import {
  redisTransportPlugin,
  type RedisTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const commandConfigSchema = z.object({
  command: field
    .enum(["PING", "INFO", "GET"], {
      label: "Command",
      description: "Redis command to execute",
      labels: {
        PING: { label: "PING", description: "Check the server answers" },
        INFO: { label: "INFO", description: "Read server information" },
        GET: { label: "GET", description: "Read the value of a key" },
      },
    })
    .default("PING"),
  // Templatable: supports `{{ environment.* }}` so one config covers N
  // environments. Optional and legitimately variable, so there is no non-empty
  // post-render guard - an absent/empty arg is a valid Redis command shape.
  args: configString({ "x-templatable": true })
    .max(MAX_VALUE_CHARS)
    .optional()
    .describe(
      "Command argument (section for INFO, key for GET). Supports templating, e.g. {{ environment.key }}",
    )
    .meta({ title: "Argument" }),
});

export type CommandConfig = z.infer<typeof commandConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const commandResultSchema = healthResultSchema({
  response: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Response",
    "x-anomaly-enabled": false,
  }).optional(),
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
  success: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Success",
    "x-chart-true-label": "successful",
    "x-chart-false-label": "failing",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
  }),
});

export type CommandResult = z.infer<typeof commandResultSchema>;

// Aggregated result fields definition
const commandAggregatedFields = {
  avgResponseTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg response time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Latency: bias toward fewer alerts. Wider band, debounce, and both an
    // absolute floor (tens of ms so fast Redis commands do not alert on jitter)
    // and a relative floor.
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
    // Availability rate: debounce a single bad bucket and require a few
    // percent of real movement before alerting.
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};

// Type inferred from field definitions
export type CommandAggregatedResult = InferAggregatedResult<
  typeof commandAggregatedFields
>;

// ============================================================================
// COMMAND COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const commandResultContract = defineCollectorResult({
  schema: commandResultSchema,
  assertable: {
    response: { label: "Response", symptom: "returned an unexpected value", kind: "string" },
    responseTimeMs: { label: "Response time", symptom: "responded too slowly", kind: "duration", unit: "ms" },
    success: { label: "Success", symptom: "could not run the command", kind: "boolean" },
  },
});

/**
 * Built-in Redis command collector.
 * Executes Redis commands and checks results.
 */
export class CommandCollector implements CollectorStrategy<
  RedisTransportClient,
  CommandConfig,
  CommandResult,
  typeof commandAggregatedFields
> {
  id = "command";
  label = "Redis command";
  instanceNoun = { singular: "command", plural: "commands" };
  description = "Execute a Redis command and check the result";

  supportedPlugins = [redisTransportPlugin];

  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: CommandConfig | undefined;
    result: CommandResult | undefined;
  }): string | undefined {
    if (!config) return undefined;
    return config.args ? `${config.command} ${config.args}` : config.command;
  }

  config = new Versioned({ version: 1, schema: commandConfigSchema });
  result = new Versioned({ version: 1, schema: commandResultSchema });
  resultContract = commandResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: commandAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: CommandConfig;
    client: RedisTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<CommandResult>> {
    const startTime = Date.now();

    const response = await client.exec({
      cmd: config.command,
      args: config.args ? [config.args] : undefined,
    });

    const responseTimeMs = Date.now() - startTime;

    return {
      result: {
        response: response.value,
        responseTimeMs,
        success: !response.error,
      },
      error: response.error,
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: CommandAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<CommandResult>;
  }): CommandAggregatedResult {
    const metadata = run.metadata;

    return {
      avgResponseTimeMs: mergeAverage({
        existing: existing?.avgResponseTimeMs,
        value: metadata?.responseTimeMs,
      }),
      successRate: mergeRate({
        existing: existing?.successRate,
        success: metadata?.success,
      }),
    };
  }
}
