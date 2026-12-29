import { z } from "zod";
import { defineCollectorResult, Versioned } from "@checkstack/common";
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
import { healthResultNumber } from "@checkstack/healthcheck-common";
import {
  sshTransportPlugin,
  type SshTransportClient,
} from "@checkstack/healthcheck-ssh-common";
import { measuredResult, noMeasurementError } from "./no-measurement";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const memoryConfigSchema = z.object({
  includeSwap: z
    .boolean()
    .default(true)
    .describe("Include swap usage in results"),
  includeBuffersCache: z
    .boolean()
    .default(false)
    .describe("Include buffers/cache breakdown"),
});

export type MemoryConfig = z.infer<typeof memoryConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const memoryResultSchema = z.object({
  totalMb: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Total memory",
    "x-chart-unit": "MB",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  usedMb: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Used memory",
    "x-chart-unit": "MB",
    // Off by default: absolute twin of usedPercent. The percent form is the
    // saturation signal that maps to a real problem; the MB value drifts with
    // workload without being a problem. Kept chartable.
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
  }),
  freeMb: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Free memory",
    "x-chart-unit": "MB",
    // Off by default: inverse of usedMb and therefore the same absolute twin
    // of usedPercent. Tracked via the percent form instead.
    "x-anomaly-enabled": false,
    "x-chart-priority": 40,
    "x-chart-good-direction": "up",
  }),
  usedPercent: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Memory usage",
    "x-chart-unit": "%",
    // Percent saturation signal: the canonical memory pressure metric. Kept
    // enabled and widened toward fewer false positives.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 10,
  }),
  swapUsedMb: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Swap used",
    "x-chart-unit": "MB",
    // Off by default: swap-used is usually flat near zero, so a learned
    // baseline is degenerate and the tiniest jitter fires. Swap activity is a
    // real concern but is better expressed as a static threshold than a
    // baseline anomaly. Kept chartable for opt-in.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }).optional(),
  swapTotalMb: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Swap total",
    "x-chart-unit": "MB",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }).optional(),
});

export type MemoryResult = z.infer<typeof memoryResultSchema>;

// Aggregated result fields definition
const memoryAggregatedFields = {
  avgUsedPercent: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg memory usage",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-chart-priority": 10,
  }),
  maxUsedPercent: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max memory usage",
    "x-chart-unit": "%",
    // Off by default: a max rollup alerts on the single peak sample per
    // window. The avg rollup is the stable signal; this stays chartable.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
  avgUsedMb: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg memory used",
    "x-chart-unit": "MB",
    // Off by default: absolute twin of avgUsedPercent. Tracked via the
    // percent rollup instead.
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
  }),
};

// Type inferred from field definitions
export type MemoryAggregatedResult = InferAggregatedResult<
  typeof memoryAggregatedFields
>;

// ============================================================================
// MEMORY COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const memoryResultContract = defineCollectorResult({
  schema: memoryResultSchema,
  assertable: {
    totalMb: { label: "Total memory", symptom: "has an unexpected amount of memory", kind: "number", unit: "MB" },
    usedMb: { label: "Used memory", symptom: "is using too much memory", kind: "number", unit: "MB" },
    freeMb: { label: "Free memory", symptom: "is running out of memory", kind: "number", unit: "MB" },
    usedPercent: { label: "Memory usage", symptom: "is running low on memory", kind: "percent", unit: "%" },
    swapUsedMb: { label: "Swap used", symptom: "is using too much swap", kind: "number", unit: "MB" },
    swapTotalMb: { label: "Swap total", symptom: "has an unexpected swap size", kind: "number", unit: "MB" },
  },
  defaults: [
    { field: "usedPercent", operator: "lessThan", value: 90, expectedType: "number", severity: "degraded" },
  ],
});

export class MemoryCollector implements CollectorStrategy<
  SshTransportClient,
  MemoryConfig,
  MemoryResult,
  typeof memoryAggregatedFields
> {
  id = "memory";
  label = "Memory metrics";
  instanceNoun = { singular: "metric", plural: "metrics" };
  description = "Collects RAM and swap usage via SSH";

  supportedPlugins = [sshTransportPlugin];

  config = new Versioned({ version: 1, schema: memoryConfigSchema });
  result = new Versioned({ version: 1, schema: memoryResultSchema });
  resultContract = memoryResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: memoryAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: MemoryConfig;
    client: SshTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<MemoryResult>> {
    // Use free -m for memory in megabytes
    const command = "free -m";
    const freeResult = await client.exec(command);
    const parsed = this.parseFreeOutput(freeResult.stdout);

    const result: MemoryResult = {
      totalMb: parsed.totalMb,
      usedMb: parsed.usedMb,
      freeMb: parsed.freeMb,
      usedPercent: parsed.usedPercent,
    };

    if (parsed.totalMb === 0) {
      return {
        result,
        error: noMeasurementError({ what: "memory usage", command, result: freeResult }),
      };
    }

    if (config.includeSwap && parsed.swapTotalMb > 0) {
      result.swapTotalMb = parsed.swapTotalMb;
      result.swapUsedMb = parsed.swapUsedMb;
    }

    return { result };
  }

  mergeResult(
    { existing, run }: { existing: MemoryAggregatedResult | undefined; run: HealthCheckRunForAggregation<MemoryResult> },
  ): MemoryAggregatedResult {
    const metadata = measuredResult(run);

    return {
      avgUsedPercent: mergeAverage(
        { existing: existing?.avgUsedPercent, value: metadata?.usedPercent },
      ),
      maxUsedPercent: mergeMinMax(
        { existing: existing?.maxUsedPercent, value: metadata?.usedPercent },
      ),
      avgUsedMb: mergeAverage({ existing: existing?.avgUsedMb, value: metadata?.usedMb }),
    };
  }

  // ============================================================================
  // PARSING HELPERS
  // ============================================================================

  private parseFreeOutput(output: string): {
    totalMb: number;
    usedMb: number;
    freeMb: number;
    usedPercent: number;
    swapTotalMb: number;
    swapUsedMb: number;
  } {
    // Format:
    //               total        used        free      shared  buff/cache   available
    // Mem:          15896        5234        1234         123        9428       10234
    // Swap:          4096         512        3584

    const lines = output.trim().split("\n");
    const memLine = lines.find((l) => l.startsWith("Mem:"));
    const swapLine = lines.find((l) => l.startsWith("Swap:"));

    const memParts = memLine?.split(/\s+/).map(Number) ?? [];
    const swapParts = swapLine?.split(/\s+/).map(Number) ?? [];

    const totalMb = memParts[1] || 0;
    const usedMb = memParts[2] || 0;
    const freeMb = memParts[3] || 0;
    const usedPercent =
      totalMb > 0 ? Math.round((usedMb / totalMb) * 100 * 10) / 10 : 0;

    return {
      totalMb,
      usedMb,
      freeMb,
      usedPercent,
      swapTotalMb: swapParts[1] || 0,
      swapUsedMb: swapParts[2] || 0,
    };
  }

  private avg(nums: number[]): number {
    return (
      Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10
    );
  }
}
