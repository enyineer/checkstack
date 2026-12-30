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

const cpuConfigSchema = z.object({
  includeLoadAverage: z
    .boolean()
    .default(true)
    .describe("Include 1m, 5m, 15m load averages"),
  includeCoreCount: z
    .boolean()
    .default(true)
    .describe("Include number of CPU cores"),
});

export type CpuConfig = z.infer<typeof cpuConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const cpuResultSchema = z.object({
  usagePercent: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "CPU usage",
    "x-chart-unit": "%",
    // Percent saturation signal: the canonical CPU pressure metric. Kept
    // enabled but widened toward fewer false positives. CPU usage is very
    // spiky run-to-run, so the band errs wide, debounces over several
    // samples, and ignores small percent moves.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 10,
    "x-anomaly-min-relative-delta": 0.25,
    "x-chart-priority": 10,
  }),
  loadAvg1m: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Load (1m)",
    // Off by default: 1m load is the noisiest load window and swings wildly
    // run-to-run, so a learned baseline produces alert fatigue. Still
    // chartable, and the 15m trend is the stable signal to alert on.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }).optional(),
  loadAvg5m: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Load (5m)",
    // Off by default: redundant with the 15m trend and still spiky enough to
    // generate noise. Kept chartable for context.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }).optional(),
  loadAvg15m: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Load (15m)",
    // The stable load window: smooth enough to baseline and the meaningful
    // saturation trend. Kept enabled but widened. Load is unbounded so the
    // relative floor guards small absolute machines.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 20,
  }).optional(),
  coreCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "CPU cores",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }).optional(),
});

export type CpuResult = z.infer<typeof cpuResultSchema>;

// Aggregated result fields definition
const cpuAggregatedFields = {
  avgUsagePercent: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg CPU usage",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-chart-priority": 10,
  }),
  maxUsagePercent: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max CPU usage",
    "x-chart-unit": "%",
    // Off by default: a max rollup captures the single spikiest sample per
    // window, so it alerts on transient bursts. The avg rollup is the stable
    // pressure signal; this stays chartable.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
  avgLoadAvg1m: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg load (1m)",
    // Off by default: mirrors the noisy 1m load window (disabled above) and
    // adds no stable signal over the 15m trend.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
};

// Type inferred from field definitions
export type CpuAggregatedResult = InferAggregatedResult<
  typeof cpuAggregatedFields
>;

// ============================================================================
// CPU COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const cpuResultContract = defineCollectorResult({
  schema: cpuResultSchema,
  assertable: {
    usagePercent: { label: "CPU usage", symptom: "is using too much CPU", kind: "percent", unit: "%" },
    loadAvg1m: { label: "Load (1m)", symptom: "has a high load", kind: "number" },
    loadAvg5m: { label: "Load (5m)", symptom: "has a high load", kind: "number" },
    loadAvg15m: { label: "Load (15m)", symptom: "has a high load", kind: "number" },
    coreCount: { label: "CPU cores", symptom: "has an unexpected number of CPU cores", kind: "number" },
  },
  defaults: [
    { field: "usagePercent", operator: "lessThan", value: 90, expectedType: "number", severity: "degraded" },
  ],
});

/** A load of 0.00 is a measurement; only a missing number is none. */
function parseLoad(text: string | undefined): number | undefined {
  const value = Number.parseFloat(text ?? "");
  return Number.isNaN(value) ? undefined : value;
}

export class CpuCollector implements CollectorStrategy<
  SshTransportClient,
  CpuConfig,
  CpuResult,
  typeof cpuAggregatedFields
> {
  id = "cpu";
  label = "CPU metrics";
  instanceNoun = { singular: "metric", plural: "metrics" };
  description = "Collects CPU usage, load averages, and core count via SSH";

  supportedPlugins = [sshTransportPlugin];

  config = new Versioned({ version: 1, schema: cpuConfigSchema });
  result = new Versioned({ version: 1, schema: cpuResultSchema });
  resultContract = cpuResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: cpuAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: CpuConfig;
    client: SshTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<CpuResult>> {
    // Get CPU usage from /proc/stat (two samples to calculate delta)
    // Without a pipe, which would hide why the file cannot be read.
    const command = "head -n 1 /proc/stat";
    const stat1 = await client.exec(command);
    await new Promise((resolve) => setTimeout(resolve, 100)); // 100ms sample
    const stat2 = await client.exec(command);

    const usagePercent = this.calculateCpuUsage(stat1.stdout, stat2.stdout);

    if (usagePercent === undefined) {
      return {
        result: { usagePercent: 0 },
        error: noMeasurementError({ what: "CPU usage", command, result: stat2 }),
      };
    }

    const result: CpuResult = { usagePercent };

    // Get load averages
    if (config.includeLoadAverage) {
      const uptime = await client.exec("cat /proc/loadavg");
      const loads = this.parseLoadAvg(uptime.stdout);
      result.loadAvg1m = loads.load1m;
      result.loadAvg5m = loads.load5m;
      result.loadAvg15m = loads.load15m;
    }

    // Get core count
    if (config.includeCoreCount) {
      const nproc = await client.exec("nproc");
      result.coreCount = Number.parseInt(nproc.stdout.trim(), 10) || undefined;
    }

    return { result };
  }

  mergeResult(
    { existing, run }: { existing: CpuAggregatedResult | undefined; run: HealthCheckRunForAggregation<CpuResult> },
  ): CpuAggregatedResult {
    const metadata = measuredResult(run);

    return {
      avgUsagePercent: mergeAverage(
        { existing: existing?.avgUsagePercent, value: metadata?.usagePercent },
      ),
      maxUsagePercent: mergeMinMax(
        { existing: existing?.maxUsagePercent, value: metadata?.usagePercent },
      ),
      avgLoadAvg1m: mergeAverage({ existing: existing?.avgLoadAvg1m, value: metadata?.loadAvg1m }),
    };
  }

  // ============================================================================
  // PARSING HELPERS
  // ============================================================================

  private parseCpuStat(
    output: string,
  ): { idle: number; total: number } | undefined {
    // Format: cpu user nice system idle iowait irq softirq steal guest guest_nice
    // The first line sums up all cores.
    const [label, ...columns] = (output.trim().split("\n")[0] ?? "").split(/\s+/);
    const parts = columns.map(Number);
    if (label !== "cpu" || parts.length < 4 || parts.some((part) => Number.isNaN(part))) {
      return undefined;
    }
    const idle = (parts[3] ?? 0) + (parts[4] ?? 0); // idle + iowait
    // guest and guest_nice are already counted in user and nice.
    const total = parts.slice(0, 8).reduce((a, b) => a + b, 0);
    return { idle, total };
  }

  /** Undefined when the two samples hold no measurement. */
  private calculateCpuUsage(stat1: string, stat2: string): number | undefined {
    const s1 = this.parseCpuStat(stat1);
    const s2 = this.parseCpuStat(stat2);
    if (!s1 || !s2) return undefined;

    const idleDelta = s2.idle - s1.idle;
    const totalDelta = s2.total - s1.total;

    // The counters of an idle host move too (idle time counts), so counters
    // that stand still are not kept by this system.
    if (totalDelta <= 0) return undefined;

    return Math.round(((totalDelta - idleDelta) / totalDelta) * 100 * 10) / 10;
  }

  private parseLoadAvg(output: string): {
    load1m?: number;
    load5m?: number;
    load15m?: number;
  } {
    // Format: 0.00 0.01 0.05 1/234 5678
    const parts = output.trim().split(/\s+/);
    return {
      load1m: parseLoad(parts[0]),
      load5m: parseLoad(parts[1]),
      load15m: parseLoad(parts[2]),
    };
  }

  private avg(nums: number[]): number {
    return (
      Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10
    );
  }
}
