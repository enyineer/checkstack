import { z } from "zod";
import { defineCollectorResult, Versioned } from "@checkstack/common";
import { MAX_PATH_CHARS } from "@checkstack/backend-api";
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
  sshTransportPlugin,
  type SshTransportClient,
} from "@checkstack/healthcheck-ssh-common";
import { measuredResult, noMeasurementError } from "./no-measurement";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const diskConfigSchema = z.object({
  mountPoint: z
    .string()
    .min(1)
    .max(MAX_PATH_CHARS)
    .regex(/^[\w/.:-]+$/, "Mount point contains invalid characters")
    .default("/")
    .describe("Mount point to monitor (e.g., /, /home, /var)"),
});

export type DiskConfig = z.infer<typeof diskConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const diskResultSchema = z.object({
  filesystem: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Filesystem",
    "x-anomaly-enabled": false,
  }),
  totalGb: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Total disk",
    "x-chart-unit": "GB",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  usedGb: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Used disk",
    "x-chart-unit": "GB",
    // Off by default: absolute twin of usedPercent. Saturation is tracked via
    // the percent form; the absolute GB value drifts with normal growth
    // without being a problem. Kept chartable.
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
  }),
  availableGb: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Available disk",
    "x-chart-unit": "GB",
    // Off by default: inverse of usedGb and therefore the same absolute twin
    // of usedPercent. Tracked via the percent form instead.
    "x-anomaly-enabled": false,
    "x-chart-priority": 40,
    "x-chart-good-direction": "up",
  }),
  usedPercent: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Disk usage",
    "x-chart-unit": "%",
    // Percent saturation signal: the canonical disk-fill metric. Disk usage
    // is slow-moving and the best-behaved of the saturation signals, so a
    // sudden baseline jump is a genuine anomaly. Kept enabled and widened.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 10,
  }),
  mountPoint: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Mount point",
    "x-anomaly-enabled": false,
  }),
});

export type DiskResult = z.infer<typeof diskResultSchema>;

// Aggregated result fields definition
const diskAggregatedFields = {
  avgUsedPercent: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg disk usage",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-chart-priority": 10,
  }),
  maxUsedPercent: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max disk usage",
    "x-chart-unit": "%",
    // Off by default: a max rollup alerts on the single peak sample per
    // window. The avg rollup is the stable signal; this stays chartable.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
};

// Type inferred from field definitions
export type DiskAggregatedResult = InferAggregatedResult<
  typeof diskAggregatedFields
>;

// ============================================================================
// DISK COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const diskResultContract = defineCollectorResult({
  schema: diskResultSchema,
  assertable: {
    filesystem: { label: "Filesystem", symptom: "has an unexpected filesystem", kind: "string" },
    totalGb: { label: "Total disk space", symptom: "has an unexpected disk size", kind: "number", unit: "GB" },
    usedGb: { label: "Used disk space", symptom: "is using too much disk space", kind: "number", unit: "GB" },
    availableGb: { label: "Available disk space", symptom: "is running out of disk space", kind: "number", unit: "GB" },
    usedPercent: { label: "Disk usage", symptom: "is running out of disk space", kind: "percent", unit: "%" },
    mountPoint: { label: "Mount point", symptom: "has an unexpected mount point", kind: "string" },
  },
  defaults: [
    { field: "usedPercent", operator: "lessThan", value: 90, expectedType: "number", severity: "degraded" },
  ],
});

export class DiskCollector implements CollectorStrategy<
  SshTransportClient,
  DiskConfig,
  DiskResult,
  typeof diskAggregatedFields
> {
  id = "disk";
  label = "Disk metrics";
  instanceNoun = { singular: "metric", plural: "metrics" };
  description = "Collects disk usage for a specific mount point via SSH";

  supportedPlugins = [sshTransportPlugin];

  config = new Versioned({ version: 1, schema: diskConfigSchema });
  result = new Versioned({ version: 1, schema: diskResultSchema });
  resultContract = diskResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: diskAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: DiskConfig;
    client: SshTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<DiskResult>> {
    // SECURITY: Validate mount point against shell injection
    const SAFE_MOUNT_POINT_REGEX = /^[\w/.:-]+$/;
    if (!SAFE_MOUNT_POINT_REGEX.test(config.mountPoint)) {
      return {
        result: {
          filesystem: "error",
          totalGb: 0,
          usedGb: 0,
          availableGb: 0,
          usedPercent: 0,
          mountPoint: config.mountPoint,
        },
        error: `Invalid mount point: contains unsafe characters`,
      };
    }

    // POSIX output in 1K blocks: one line per filesystem, however long its
    // name, on every kind of host.
    // SECURITY: Use shell-escaped single quotes to prevent injection
    const escapedMountPoint = config.mountPoint.replaceAll(
      "'",
      String.raw`'\''`,
    );
    const command = `df -Pk '${escapedMountPoint}'`;
    const dfResult = await client.exec(command);
    const measured = this.parseDfOutput(dfResult.stdout);
    if (!measured) {
      return {
        result: {
          filesystem: "unknown",
          totalGb: 0,
          usedGb: 0,
          availableGb: 0,
          usedPercent: 0,
          mountPoint: config.mountPoint,
        },
        error: noMeasurementError({ what: "disk usage", command, result: dfResult }),
      };
    }

    return { result: { ...measured, mountPoint: config.mountPoint } };
  }

  mergeResult(
    { existing, run }: { existing: DiskAggregatedResult | undefined; run: HealthCheckRunForAggregation<DiskResult> },
  ): DiskAggregatedResult {
    const metadata = measuredResult(run);

    return {
      avgUsedPercent: mergeAverage(
        { existing: existing?.avgUsedPercent, value: metadata?.usedPercent },
      ),
      maxUsedPercent: mergeMinMax(
        { existing: existing?.maxUsedPercent, value: metadata?.usedPercent },
      ),
    };
  }

  // ============================================================================
  // PARSING HELPERS
  // ============================================================================

  private parseDfOutput(
    output: string,
  ): Omit<DiskResult, "mountPoint"> | undefined {
    // Format: Filesystem     1024-blocks      Used Available Capacity Mounted on
    //         /dev/sda1        104857600  47185920  57671680      45% /
    // A pseudo filesystem without a size shows "-" as its capacity.
    const row = output.trim().split("\n").at(-1)?.trim() ?? "";
    const match = /\s(\d+)\s+(\d+)\s+(-?\d+)\s+(\d+)%\s/.exec(row);
    if (!match) return undefined;
    const [, total, used, available, percent] = match;
    if (Number(total) === 0) return undefined;
    // Rounded up, as df itself does for larger units.
    const toGb = (kilobytes: string | undefined) =>
      Math.ceil(Number(kilobytes) / (1024 * 1024));
    return {
      // The name may contain spaces, so it is everything before the numbers.
      filesystem: row.slice(0, match.index).trim(),
      totalGb: toGb(total),
      usedGb: toGb(used),
      availableGb: toGb(available),
      usedPercent: Number(percent),
    };
  }

  private avg(nums: number[]): number {
    return (
      Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10
    );
  }
}
