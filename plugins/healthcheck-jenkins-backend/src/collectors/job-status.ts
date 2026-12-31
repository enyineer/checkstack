import { z } from "zod";
import {
  defineCollectorResult,
  Versioned,
  configString,
} from "@checkstack/common";
import { MAX_PATH_CHARS } from "@checkstack/backend-api";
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
  quoteInstanceValue,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultBoolean,
} from "@checkstack/healthcheck-common";
import {
  jenkinsTransportPlugin,
  type JenkinsTransportClient,
} from "../transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const jobStatusConfigSchema = z.object({
  // Templatable: supports `{{ environment.jobName }}` so one config covers N
  // environments. Presence is enforced POST-RENDER in `execute` (an empty
  // render must not silently probe an empty job path and look healthy).
  jobName: configString({ "x-templatable": true })
    .min(1)
    .max(MAX_PATH_CHARS)
    .describe(
      "Full job path (e.g., 'folder/job-name' or 'my-job').",
    ),
  checkLastBuild: z
    .boolean()
    .default(true)
    .describe(
      "Read the last completed build. When off, remove the rules on the last build, including the default one on its result: they have no value to check and fail every run.",
    ),
});

export type JobStatusConfig = z.infer<typeof jobStatusConfigSchema>;

/**
 * Post-render validator for the required `jobName`. The stored value is a
 * templatable string, so `.min(1)` cannot meaningfully run at store time against
 * a template; the executor renders `{{ environment.* }}` per environment, then
 * this rejects a render that collapsed to empty/whitespace. An empty job path is
 * a config error - transport-failure semantics - not a "healthy" empty probe.
 */
const renderedRequiredSchema = z.string().trim().min(1);

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const jobStatusResultSchema = z.object({
  jobName: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Job name",
    "x-anomaly-enabled": false,
  }),
  buildable: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Buildable",
    "x-chart-true-label": "buildable",
    "x-chart-false-label": "not buildable",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 20,
  }),
  lastBuildNumber: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Last Build #",
    "x-anomaly-enabled": false,
  }).optional(),
  lastBuildResult: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Last build result",
    "x-anomaly-enabled": false,
    "x-chart-priority": 10,
  }).optional(),
  lastBuildDurationMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Build duration",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 30,
  }).optional(),
  lastBuildTimestamp: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Last build time",
    "x-anomaly-enabled": false,
  }).optional(),
  timeSinceLastBuildMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Time since last build",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": false,
  }).optional(),
  // Momentary, like `inQueue` below: a normal part of the schedule.
  building: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Building",
    "x-chart-true-label": "building",
    "x-chart-false-label": "idle",
    "x-anomaly-enabled": false,
  }).optional(),
  // Momentary "is this job queued right now" flag. It flips between runs as
  // a normal part of scheduling and is not a problem signal, so dominance
  // over it produces noise. Off by default; queue saturation is covered by
  // the dedicated queue-info collector.
  inQueue: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "In queue",
    "x-chart-true-label": "queued",
    "x-chart-false-label": "not queued",
    "x-anomaly-enabled": false,
  }),
  color: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Status color",
    "x-anomaly-enabled": false,
  }),
});

export type JobStatusResult = z.infer<typeof jobStatusResultSchema>;

// Aggregated result fields definition
const jobStatusAggregatedFields = {
  avgBuildDurationMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg build duration",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 30,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 10,
    "x-chart-priority": 10,
  }),
  buildableRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Enabled rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 10,
    "x-chart-priority": 20,
  }),
};

// Type inferred from field definitions
export type JobStatusAggregatedResult = InferAggregatedResult<
  typeof jobStatusAggregatedFields
>;

// ============================================================================
// JOB STATUS COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const jobStatusResultContract = defineCollectorResult({
  schema: jobStatusResultSchema,
  assertable: {
    jobName: { label: "Job name", symptom: "has an unexpected job name", kind: "string" },
    buildable: { label: "Buildable", symptom: "cannot be built", kind: "boolean" },
    lastBuildNumber: { label: "Last build number", symptom: "has an unexpected last build", kind: "number" },
    lastBuildResult: { label: "Last build result", symptom: "had an unexpected last build result", kind: "enum", enumLabels: {"SUCCESS": "Success", "FAILURE": "Failure", "UNSTABLE": "Unstable", "ABORTED": "Aborted", "NOT_BUILT": "Not built"} },
    lastBuildDurationMs: { label: "Build duration", symptom: "had a slow last build", kind: "duration", unit: "ms" },
    lastBuildTimestamp: { label: "Last build time", symptom: "has an unexpected last build time", kind: "number" },
    timeSinceLastBuildMs: { label: "Time since last build", symptom: "has not built recently", kind: "duration", unit: "ms" },
    building: { label: "Building", symptom: "has an unexpected build in progress", kind: "boolean" },
    inQueue: { label: "In queue", symptom: "is stuck in the queue", kind: "boolean" },
    color: { label: "Status color", symptom: "has an unexpected status color", kind: "string" },
  },
  defaults: [
    { field: "lastBuildResult", operator: "equals", value: "SUCCESS", expectedType: "string" },
  ],
});

/**
 * Collector for Jenkins job status.
 * Monitors individual job health and last build information.
 */
export class JobStatusCollector implements CollectorStrategy<
  JenkinsTransportClient,
  JobStatusConfig,
  JobStatusResult,
  typeof jobStatusAggregatedFields
> {
  id = "job-status";
  label = "Job status";
  instanceNoun = { singular: "job", plural: "jobs" };
  description = "Monitor Jenkins job status and last build information";

  supportedPlugins = [jenkinsTransportPlugin];
  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: JobStatusConfig | undefined;
    result: JobStatusResult | undefined;
  }): string | undefined {
    const quoted = quoteInstanceValue({ value: config?.jobName });
    return quoted ? `Job ${quoted}` : undefined;
  }

  config = new Versioned({ version: 1, schema: jobStatusConfigSchema });
  result = new Versioned({ version: 1, schema: jobStatusResultSchema });
  resultContract = jobStatusResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: jobStatusAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: JobStatusConfig;
    client: JenkinsTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<JobStatusResult>> {
    // Post-render guard: reject a template that rendered to empty before probing
    // an empty job path (which would otherwise return a misleading result).
    const jobName = renderedRequiredSchema.safeParse(config.jobName);
    if (!jobName.success) {
      return {
        result: {
          jobName: config.jobName,
          buildable: false,
          inQueue: false,
          color: "notbuilt",
        },
        error:
          `Rendered jobName is empty: ${JSON.stringify(config.jobName)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      };
    }

    // Encode job path for URL (handle folders)
    const jobPath = jobName.data
      .split("/")
      .map((part) => `job/${encodeURIComponent(part)}`)
      .join("/");

    const response = await client.exec({
      path: `/${jobPath}/api/json`,
      query: {
        // `lastBuild` is the RUNNING build while there is one, and that has no
        // result yet, so the outcome comes from the last completed build.
        tree: "name,buildable,color,inQueue,lastBuild[building],lastCompletedBuild[number,result,duration,timestamp]",
      },
    });

    if (response.error) {
      return {
        result: {
          jobName: config.jobName,
          buildable: false,
          inQueue: false,
          color: "notbuilt",
        },
        error: response.error,
      };
    }

    const data = response.data as {
      name?: string;
      buildable?: boolean;
      color?: string;
      inQueue?: boolean;
      lastBuild?: { building?: boolean } | null;
      lastCompletedBuild?: {
        number?: number;
        result?: string;
        duration?: number;
        timestamp?: number;
      } | null;
    };

    const result: JobStatusResult = {
      jobName: data.name || config.jobName,
      buildable: data.buildable ?? true,
      color: data.color || "notbuilt",
      inQueue: data.inQueue ?? false,
      building: data.lastBuild?.building ?? false,
    };

    if (config.checkLastBuild) {
      const build = data.lastCompletedBuild;
      // A job that never finished a build has no outcome yet. Jenkins' own word
      // for that keeps a rule on the result readable instead of "not found".
      result.lastBuildResult = build ? build.result || "UNKNOWN" : "NOT_BUILT";
      if (build) {
        result.lastBuildNumber = build.number;
        result.lastBuildDurationMs = build.duration;
        result.lastBuildTimestamp = build.timestamp;
        if (build.timestamp) {
          result.timeSinceLastBuildMs = Date.now() - build.timestamp;
        }
      }
    }

    return {
      result,
    };
  }

  mergeResult(
    { existing, run }: { existing: JobStatusAggregatedResult | undefined; run: HealthCheckRunForAggregation<JobStatusResult> },
  ): JobStatusAggregatedResult {
    const metadata = run.metadata;
    const outcome = metadata?.lastBuildResult;
    const hasOutcome =
      outcome !== undefined && outcome !== "UNKNOWN" && outcome !== "NOT_BUILT";

    return {
      avgBuildDurationMs: mergeAverage(
        { existing: existing?.avgBuildDurationMs, value: metadata?.lastBuildDurationMs },
      ),
      successRate: mergeRate(
        { existing: existing?.successRate, success: hasOutcome ? outcome === "SUCCESS" : undefined },
      ),
      buildableRate: mergeRate({ existing: existing?.buildableRate, success: metadata?.buildable }),
    };
  }
}
