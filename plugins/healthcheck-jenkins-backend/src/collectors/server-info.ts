import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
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
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  jenkinsTransportPlugin,
  type JenkinsTransportClient,
} from "../transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const serverInfoConfigSchema = z.object({});

export type ServerInfoConfig = z.infer<typeof serverInfoConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const serverInfoResultSchema = z.object({
  jenkinsVersion: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Jenkins version",
    "x-anomaly-enabled": false,
  }),
  mode: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Server mode",
    "x-anomaly-enabled": false,
  }),
  // Echo of provisioned capacity: near-constant, so a baseline is
  // meaningless and only fires on the tiniest configuration jitter.
  numExecutors: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Executors",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  usableWorkers: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Usable workers",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  // Grows monotonically as jobs are created and varies widely between
  // servers; no stable baseline and no good/bad direction. High
  // false-positive risk, so off by default.
  totalJobs: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Total jobs",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  uptime: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Uptime",
    "x-chart-unit": "hours",
    "x-anomaly-enabled": false,
    "x-chart-priority": 10,
  }).optional(),
});

export type ServerInfoResult = z.infer<typeof serverInfoResultSchema>;

// Aggregated result fields definition
const serverInfoAggregatedFields = {
  // Echo of provisioned capacity; near-constant, no meaningful baseline.
  avgExecutors: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg executors",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  // Job count grows monotonically and varies widely between servers; no
  // stable baseline and no good/bad direction.
  avgTotalJobs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg jobs",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
};

// Type inferred from field definitions
export type ServerInfoAggregatedResult = InferAggregatedResult<
  typeof serverInfoAggregatedFields
>;

// ============================================================================
// SERVER INFO COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const serverInfoResultContract = defineCollectorResult({
  schema: serverInfoResultSchema,
  assertable: {
    jenkinsVersion: { label: "Jenkins version", symptom: "runs an unexpected version", kind: "string" },
    mode: { label: "Server mode", symptom: "runs in an unexpected mode", kind: "string" },
    numExecutors: { label: "Executors", symptom: "has an unexpected number of executors", kind: "number" },
    usableWorkers: { label: "Usable workers", symptom: "has too few usable workers", kind: "number" },
    totalJobs: { label: "Total jobs", symptom: "has an unexpected number of jobs", kind: "number" },
    uptime: { label: "Uptime", symptom: "has an unexpected uptime", kind: "number", unit: "hours" },
  },
});

/**
 * Built-in collector for Jenkins server information.
 * Fetches basic server health metrics via /api/json.
 */
export class ServerInfoCollector implements CollectorStrategy<
  JenkinsTransportClient,
  ServerInfoConfig,
  ServerInfoResult,
  typeof serverInfoAggregatedFields
> {
  id = "server-info";
  label = "Server info";
  instanceNoun = { singular: "server", plural: "servers" };
  description = "Collects Jenkins server information and health metrics";

  supportedPlugins = [jenkinsTransportPlugin];

  config = new Versioned({ version: 1, schema: serverInfoConfigSchema });
  result = new Versioned({ version: 1, schema: serverInfoResultSchema });
  resultContract = serverInfoResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: serverInfoAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: ServerInfoConfig;
    client: JenkinsTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<ServerInfoResult>> {
    const response = await client.exec({
      path: "/api/json",
      query: {
        tree: "mode,numExecutors,usableWorkers,jobs[name]",
      },
    });

    if (response.error) {
      return {
        result: {
          jenkinsVersion: "",
          mode: "",
          numExecutors: 0,
          usableWorkers: 0,
          totalJobs: 0,
        },
        error: response.error,
      };
    }

    const data = response.data as {
      mode?: string;
      numExecutors?: number;
      usableWorkers?: number;
      jobs?: Array<{ name: string }>;
    };

    return {
      result: {
        jenkinsVersion: response.jenkinsVersion || "unknown",
        mode: data.mode || "NORMAL",
        numExecutors: data.numExecutors || 0,
        usableWorkers: data.usableWorkers || 0,
        totalJobs: data.jobs?.length || 0,
      },
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: ServerInfoAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<ServerInfoResult>;
  }): ServerInfoAggregatedResult {
    const metadata = run.metadata;

    return {
      avgExecutors: mergeAverage({
        existing: existing?.avgExecutors,
        value: metadata?.numExecutors,
      }),
      avgTotalJobs: mergeAverage({
        existing: existing?.avgTotalJobs,
        value: metadata?.totalJobs,
      }),
    };
  }
}
