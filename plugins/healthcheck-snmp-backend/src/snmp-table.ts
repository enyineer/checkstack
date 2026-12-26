import {
  aggregatedAverage,
  aggregatedCounter,
  mergeAverage,
  mergeCounter,
  VersionedAggregated,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import type { z } from "zod";
import type { SnmpVarbindResult } from "./transport-client";

/** Types an agent returns when it has no such value: answered, but empty. */
const EXCEPTION_TYPES = new Set(["noSuchObject", "noSuchInstance", "endOfMibView"]);

export interface SnmpEntry {
  type: string;
  value?: number;
  text: string;
}

/**
 * The per-OID map exposed to assertions: `{ "<oid>": { type, value?, text } }`.
 * Assert on one OID with a JSONPath such as `$['1.3.6.1.2.1.2.2.1.8.2'].value`.
 */
export function buildEntries({
  varbinds,
}: {
  varbinds: SnmpVarbindResult[];
}): Record<string, SnmpEntry> {
  const entries: Record<string, SnmpEntry> = {};
  for (const varbind of varbinds) {
    entries[varbind.oid] = {
      type: varbind.valueType,
      ...(varbind.value === undefined ? {} : { value: varbind.value }),
      text: varbind.valueString,
    };
  }
  return entries;
}

export interface NumericSummary {
  numericCount: number;
  sum?: number;
  min?: number;
  max?: number;
  avg?: number;
}

/** Sum/min/max/avg over the numeric entries; absent when there are none. */
export function summarizeNumeric({
  varbinds,
}: {
  varbinds: SnmpVarbindResult[];
}): NumericSummary {
  const numbers = varbinds
    .map((varbind) => varbind.value)
    .filter((value): value is number => value !== undefined);
  if (numbers.length === 0) return { numericCount: 0 };
  const sum = numbers.reduce((total, value) => total + value, 0);
  return {
    numericCount: numbers.length,
    sum,
    min: Math.min(...numbers),
    max: Math.max(...numbers),
    avg: sum / numbers.length,
  };
}

export function countMissing({
  varbinds,
}: {
  varbinds: SnmpVarbindResult[];
}): number {
  return varbinds.filter((varbind) => EXCEPTION_TYPES.has(varbind.valueType))
    .length;
}

// ============================================================================
// RESULT SCHEMA shared by the multi-OID and walk collectors
// ============================================================================

export const snmpTableResultSchema = healthResultSchema({
  entryCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "OIDs returned",
    "x-chart-priority": 10,
    // Row counts of a table change legitimately (interfaces, sessions).
    "x-anomaly-enabled": false,
  }),
  missingCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "OIDs without a value",
    "x-chart-priority": 20,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  truncated: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Walk capped",
    "x-chart-true-label": "capped",
    "x-chart-false-label": "complete",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }).optional(),
  numericCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Numeric values",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  sum: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Sum of values",
    "x-chart-priority": 50,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }).optional(),
  min: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Lowest value",
    "x-chart-priority": 60,
    "x-anomaly-enabled": false,
  }).optional(),
  max: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Highest value",
    "x-chart-priority": 70,
    "x-anomaly-enabled": false,
  }).optional(),
  avg: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Average value",
    "x-chart-priority": 80,
    "x-anomaly-enabled": false,
  }).optional(),
  /**
   * Every returned OID (JSON of `Record<oid, SnmpEntry>`). Ephemeral: kept with
   * the run for assertions and the viewer, never stored as a metric.
   */
  entries: healthResultString({
    "x-chart-label": "OID values",
    "x-ephemeral": true,
  }),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Response time",
    "x-chart-unit": "ms",
    "x-chart-good-direction": "down",
    "x-chart-priority": 90,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
});

export type SnmpTableResult = z.infer<typeof snmpTableResultSchema>;

export const snmpTableAggregatedFields = {
  avgResponseTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg response time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  avgEntryCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg OIDs returned",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }),
  truncatedCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Capped walks",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }),
};

export type SnmpTableAggregatedResult = InferAggregatedResult<
  typeof snmpTableAggregatedFields
>;

export function createSnmpTableAggregatedResult() {
  return new VersionedAggregated({
    version: 1,
    fields: snmpTableAggregatedFields,
  });
}

export function mergeSnmpTableAggregated({
  existing,
  run,
}: {
  existing: SnmpTableAggregatedResult | undefined;
  run: HealthCheckRunForAggregation<SnmpTableResult>;
}): SnmpTableAggregatedResult {
  const metadata = run.metadata;
  return {
    avgResponseTime: mergeAverage({
      existing: existing?.avgResponseTime,
      value: metadata?.responseTimeMs,
    }),
    avgEntryCount: mergeAverage({
      existing: existing?.avgEntryCount,
      value: metadata?.entryCount,
    }),
    truncatedCount: mergeCounter({
      existing: existing?.truncatedCount,
      increment: metadata?.truncated === true,
    }),
  };
}

/** The result every table collector returns when the probe did not complete. */
export function emptyTableResult({
  responseTimeMs = 0,
}: {
  responseTimeMs?: number;
} = {}): SnmpTableResult {
  return {
    entryCount: 0,
    missingCount: 0,
    numericCount: 0,
    entries: "{}",
    responseTimeMs,
  };
}

/** Everything a table collector reports for one multi-GET / walk response. */
export function buildTableResult({
  varbinds,
  truncated,
  responseTimeMs,
}: {
  varbinds: SnmpVarbindResult[];
  truncated?: boolean;
  responseTimeMs: number;
}): SnmpTableResult {
  return {
    entryCount: varbinds.length,
    missingCount: countMissing({ varbinds }),
    ...(truncated === undefined ? {} : { truncated }),
    ...summarizeNumeric({ varbinds }),
    entries: JSON.stringify(buildEntries({ varbinds })),
    responseTimeMs,
  };
}
