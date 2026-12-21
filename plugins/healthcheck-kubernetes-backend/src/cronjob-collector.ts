import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned, configString } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedMinMax,
  mergeMinMax,
  type CollectorResult,
  type CollectorStrategy,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import { checkName, getPath, summarizeCronJob } from "./k8s-logic";
import {
  kubernetesTransportPlugin,
  type KubernetesTransportClient,
} from "./transport-client";

const cronJobConfigSchema = z.object({
  namespace: configString({ "x-templatable": true })
    .min(1)
    .max(63)
    .describe("Namespace of the CronJob. Supports templating, e.g. {{ environment.namespace }}")
    .meta({ title: "Namespace" }),
  name: configString({ "x-templatable": true })
    .min(1)
    .max(253)
    .describe("Name of the CronJob. Supports templating, e.g. {{ environment.name }}")
    .meta({ title: "Name" }),
});

export type CronJobConfig = z.infer<typeof cronJobConfigSchema>;

const cronJobResultSchema = healthResultSchema({
  found: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Exists",
    "x-chart-true-label": "exists",
    "x-chart-false-label": "missing",
    "x-chart-priority": 5,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  suspended: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Suspended",
    "x-chart-true-label": "suspended",
    "x-chart-false-label": "active",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  // Seconds since the last successful run. Absent when it never succeeded.
  lastSuccessAgeSeconds: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Time since last success",
    "x-chart-unit": "s",
    "x-chart-good-direction": "down",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }).optional(),
  lastScheduleAgeSeconds: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Time since last schedule",
    "x-chart-unit": "s",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }).optional(),
  activeJobs: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Running jobs",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  lastJobStatus: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Last job",
    "x-chart-priority": 50,
    "x-anomaly-enabled": false,
  }),
  lastJobName: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Last job name",
    "x-chart-priority": 60,
    "x-anomaly-enabled": false,
  }).optional(),
});

export type CronJobResult = z.infer<typeof cronJobResultSchema>;

const cronJobAggregatedFields = {
  maxLastSuccessAgeSeconds: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Time since last success",
    "x-chart-unit": "s",
    "x-chart-priority": 10,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
};

export type CronJobAggregatedResult = InferAggregatedResult<
  typeof cronJobAggregatedFields
>;

const MISSING_CRONJOB: CronJobResult = {
  found: false,
  suspended: false,
  activeJobs: 0,
  lastJobStatus: "none",
};

/** What this result means to a user: assertable fields, default rules. */
export const cronJobResultContract = defineCollectorResult({
  schema: cronJobResultSchema,
  assertable: {
    found: { label: "Exists", symptom: "was not found", kind: "boolean" },
    suspended: { label: "Suspended", symptom: "is suspended", kind: "boolean" },
    lastSuccessAgeSeconds: { label: "Time since last success", symptom: "has not succeeded recently", kind: "number", unit: "s" },
    lastScheduleAgeSeconds: { label: "Time since last schedule", symptom: "has not been scheduled recently", kind: "number", unit: "s" },
    activeJobs: { label: "Running jobs", symptom: "has an unexpected number of running jobs", kind: "number" },
    lastJobStatus: {
      label: "Last job",
      symptom: "had a failed last job",
      kind: "enum",
      options: ["succeeded", "failed", "running", "pending", "none"],
    },
    lastJobName: { label: "Last job name", symptom: "ran an unexpected job", kind: "string" },
  },
  defaults: [
    { field: "found", operator: "isTrue" },
    { field: "lastJobStatus", operator: "notEquals", value: "failed" },
  ],
});

/**
 * A CronJob's recent history: age of the last successful run and the status of
 * its newest Job. A failed last job or a stale success is a metric the user
 * asserts on; "never succeeded" leaves the age absent.
 */
export class CronJobCollector implements CollectorStrategy<
  KubernetesTransportClient,
  CronJobConfig,
  CronJobResult,
  typeof cronJobAggregatedFields
> {
  id = "cronjob";
  label = "CronJob runs";
  instanceNoun = { singular: "CronJob", plural: "CronJobs" };
  description = "Check a CronJob keeps succeeding on schedule";

  supportedPlugins = [kubernetesTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: CronJobConfig | undefined;
    result: CronJobResult | undefined;
  }): string | undefined {
    return config?.name ? `CronJob ${config.namespace}/${config.name}` : undefined;
  }

  config = new Versioned({ version: 1, schema: cronJobConfigSchema });
  result = new Versioned({ version: 1, schema: cronJobResultSchema });
  resultContract = cronJobResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: cronJobAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: CronJobConfig;
    client: KubernetesTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<CronJobResult>> {
    const namespace = checkName({ value: config.namespace, label: "Namespace" });
    const name = checkName({ value: config.name, label: "Name" });
    if (!namespace.ok || !name.ok) {
      return {
        result: MISSING_CRONJOB,
        error: namespace.ok ? (name.ok ? undefined : name.error) : namespace.error,
      };
    }
    const cronJob = await getPath({
      client,
      path: `/apis/batch/v1/namespaces/${namespace.name}/cronjobs/${name.name}`,
    });
    if (cronJob.error) return { result: MISSING_CRONJOB, error: cronJob.error };
    if (cronJob.statusCode === 404) return { result: MISSING_CRONJOB };

    const jobs = await getPath({
      client,
      path: `/apis/batch/v1/namespaces/${namespace.name}/jobs`,
      query: { limit: "500" },
    });
    if (jobs.error) return { result: MISSING_CRONJOB, error: jobs.error };

    const summary = summarizeCronJob({
      cronJob: cronJob.body,
      jobs: jobs.body,
      name: name.name,
    });
    return {
      result: {
        found: summary.found,
        suspended: summary.suspended,
        activeJobs: summary.activeJobs,
        lastJobStatus: summary.lastJobStatus,
        ...(summary.lastSuccessAgeSeconds === undefined
          ? {}
          : { lastSuccessAgeSeconds: summary.lastSuccessAgeSeconds }),
        ...(summary.lastScheduleAgeSeconds === undefined
          ? {}
          : { lastScheduleAgeSeconds: summary.lastScheduleAgeSeconds }),
        ...(summary.lastJobName ? { lastJobName: summary.lastJobName } : {}),
      },
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: CronJobAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<CronJobResult>;
  }): CronJobAggregatedResult {
    return {
      maxLastSuccessAgeSeconds: mergeMinMax({
        existing: existing?.maxLastSuccessAgeSeconds,
        value: run.metadata?.lastSuccessAgeSeconds,
      }),
    };
  }
}
