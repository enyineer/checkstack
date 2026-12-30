import { z } from "zod";
import {
  defineCollectorResult,
  Versioned,
  configString,
} from "@checkstack/common";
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
  namespace: configString({ "x-templatable": true, "x-placeholder": "shop" })
    .min(1)
    .max(63)
    .describe("Namespace of the CronJob.")
    .meta({ title: "Namespace" }),
  name: configString({ "x-templatable": true, "x-placeholder": "nightly-backup" })
    .min(1)
    .max(253)
    .describe("Name of the CronJob.")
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

/** Jobs read per request, and requests per run. */
const JOB_PAGE_SIZE = 500;
const MAX_JOB_PAGES = 10;

const jobPageSchema = z.object({
  metadata: z.object({ continue: z.string().optional() }).optional(),
  items: z.array(z.unknown()).optional(),
});

/**
 * Every Job of the namespace. The list is in name order, so a part of it says
 * nothing about the newest run: a list that cannot be read whole is an error.
 */
async function listJobs({
  client,
  namespace,
}: {
  client: KubernetesTransportClient;
  namespace: string;
}): Promise<{ items: unknown[] } | { error: string }> {
  const items: unknown[] = [];
  let token: string | undefined;
  for (let page = 0; page < MAX_JOB_PAGES; page += 1) {
    const response = await getPath({
      client,
      path: `/apis/batch/v1/namespaces/${namespace}/jobs`,
      query: {
        limit: String(JOB_PAGE_SIZE),
        ...(token === undefined ? {} : { continue: token }),
      },
    });
    if (response.error) return { error: response.error };
    const parsed = jobPageSchema.safeParse(response.body);
    if (!parsed.success) return { error: "The job list could not be read" };
    items.push(...(parsed.data.items ?? []));
    token = parsed.data.metadata?.continue;
    if (!token) return { items };
  }
  return {
    error: `The namespace has more than ${JOB_PAGE_SIZE * MAX_JOB_PAGES} jobs, too many to find the newest run. Limit the job history of its CronJobs.`,
  };
}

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
  label = "Kubernetes CronJob";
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

    const jobs = await listJobs({ client, namespace: namespace.name });
    if ("error" in jobs) return { result: MISSING_CRONJOB, error: jobs.error };

    const summary = summarizeCronJob({
      cronJob: cronJob.body,
      jobs,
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
