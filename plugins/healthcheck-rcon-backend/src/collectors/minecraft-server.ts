import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeMinMax,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  rconTransportPlugin,
  type RconTransportClient,
} from "@checkstack/healthcheck-rcon-common";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const minecraftServerConfigSchema = z.object({
  includeTps: z
    .boolean()
    .default(false)
    .describe(
      "Include the server's ticks per second, TPS (Paper and Spigot servers only)",
    )
    .meta({ title: "Include ticks per second" }),
});

export type MinecraftServerConfig = z.infer<typeof minecraftServerConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const minecraftServerResultSchema = z.object({
  motd: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "MOTD",
    "x-anomaly-enabled": false,
  }).optional(),
  tps: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "TPS",
    // TPS is a real server performance signal: it sits near the healthy
    // ceiling (20) and a sustained drop means the server is lagging. Keep
    // enabled but debounce and widen the band so brief dips do not alert.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 2,
    "x-anomaly-min-relative-delta": 0.1,
    "x-chart-priority": 10,
  }).optional(),
});

export type MinecraftServerResult = z.infer<typeof minecraftServerResultSchema>;

// Aggregated result fields definition
const minecraftServerAggregatedFields = {
  avgTps: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg TPS",
    // Bucket-averaged server performance: keep enabled, debounce, and apply a
    // practical floor so brief dips do not alert.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 2,
    "x-anomaly-min-relative-delta": 0.1,
    "x-chart-priority": 10,
  }),
  minTps: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Min TPS",
    // The per-bucket minimum is dominated by single worst-case ticks and is
    // far noisier than the average twin we keep enabled. Disable to avoid
    // alert fatigue from one-off lag spikes.
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "up",
  }),
};

// Type inferred from field definitions
export type MinecraftServerAggregatedResult = InferAggregatedResult<
  typeof minecraftServerAggregatedFields
>;

// ============================================================================
// MINECRAFT SERVER COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const minecraftServerResultContract = defineCollectorResult({
  schema: minecraftServerResultSchema,
  assertable: {
    motd: { label: "Message of the day", symptom: "shows an unexpected message of the day", kind: "string" },
    tps: { label: "Ticks per second", symptom: "is running slowly", kind: "number" },
  },
});

/**
 * Minecraft server info collector.
 * Can optionally collect TPS for Paper/Spigot servers.
 */
export class MinecraftServerCollector implements CollectorStrategy<
  RconTransportClient,
  MinecraftServerConfig,
  MinecraftServerResult,
  typeof minecraftServerAggregatedFields
> {
  id = "minecraft-server";
  label = "Minecraft server";
  instanceNoun = { singular: "server status", plural: "server statuses" };
  description =
    "Get server info from Minecraft server, optionally including TPS for Paper/Spigot";

  supportedPlugins = [rconTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: minecraftServerConfigSchema });
  result = new Versioned({ version: 1, schema: minecraftServerResultSchema });
  resultContract = minecraftServerResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: minecraftServerAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: MinecraftServerConfig;
    client: RconTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<MinecraftServerResult>> {
    const result: MinecraftServerResult = {};

    // Get TPS if enabled (Paper/Spigot servers)
    if (config.includeTps) {
      try {
        const tpsResponse = await client.exec("tps");
        result.tps = this.parseTpsResponse(tpsResponse.response);
      } catch {
        // TPS command may not be available on vanilla servers
      }
    }

    return { result };
  }

  /**
   * Parse TPS from Paper/Spigot server response.
   * Format varies, but commonly: "TPS from last 1m, 5m, 15m: 20.0, 20.0, 20.0"
   * or "§6TPS from last 1m, 5m, 15m: §a*20.0, §a*20.0, §a*20.0"
   */
  private parseTpsResponse(response: string): number | undefined {
    // Remove color codes (§X format) and asterisks
    const cleaned = response
      .replaceAll(/§[0-9a-fk-or]/gi, "")
      .replaceAll("*", "");

    // Look for TPS values after the colon
    // Format: "TPS from last 1m, 5m, 15m: 19.5, 19.8, 20.0"
    const colonIndex = cleaned.indexOf(":");
    if (colonIndex !== -1) {
      const valuesSection = cleaned.slice(colonIndex + 1);
      const match = valuesSection.match(/(\d+\.?\d*)/);
      if (match) {
        const tps = Number.parseFloat(match[1]);
        if (!Number.isNaN(tps) && tps >= 0 && tps <= 20) {
          return Math.round(tps * 10) / 10;
        }
      }
    }

    return undefined;
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: MinecraftServerAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<MinecraftServerResult>;
  }): MinecraftServerAggregatedResult {
    const metadata = run.metadata;

    const avgState = mergeAverage({
      existing: existing?.avgTps,
      value: metadata?.tps,
    });
    const minState = mergeMinMax({
      existing: existing?.minTps,
      value: metadata?.tps,
    });

    return {
      avgTps: { ...avgState, avg: Math.round(avgState.avg * 10) / 10 },
      minTps: minState,
    };
  }
}
