import { z } from "zod";
import { field, defineCollectorResult } from "@checkstack/common";
import { Versioned, configString } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  mergeAverage,
  mergeRate,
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
import {
  MISSING_WORKLOAD,
  WORKLOAD_RESOURCE,
  checkName,
  getPath,
  summarizeWorkload,
} from "./k8s-logic";
import {
  kubernetesTransportPlugin,
  type KubernetesTransportClient,
} from "./transport-client";

const workloadConfigSchema = z.object({
  kind: field
    .enum(["Deployment", "StatefulSet", "DaemonSet"], {
      label: "Kind",
      description: "The workload type",
      labels: {
        Deployment: { label: "Deployment", description: "A stateless app" },
        StatefulSet: { label: "StatefulSet", description: "A stateful app with stable identities" },
        DaemonSet: { label: "DaemonSet", description: "One pod per node" },
      },
    })
    .default("Deployment"),
  namespace: configString({ "x-templatable": true })
    .min(1)
    .max(63)
    .describe("Namespace of the workload. Supports templating, e.g. {{ environment.namespace }}")
    .meta({ title: "Namespace" }),
  name: configString({ "x-templatable": true })
    .min(1)
    .max(253)
    .describe("Name of the workload. Supports templating, e.g. {{ environment.name }}")
    .meta({ title: "Name" }),
});

export type WorkloadConfig = z.infer<typeof workloadConfigSchema>;

const workloadResultSchema = healthResultSchema({
  found: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Exists",
    "x-chart-true-label": "exists",
    "x-chart-false-label": "missing",
    "x-chart-priority": 5,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  desiredReplicas: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Desired replicas",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  readyReplicas: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Ready replicas",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  availableReplicas: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Available replicas",
    "x-chart-priority": 30,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  updatedReplicas: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Updated replicas",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  rolloutComplete: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Rollout complete",
    "x-chart-true-label": "complete",
    "x-chart-false-label": "in progress",
    "x-chart-priority": 50,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  rolloutStatus: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Rollout status",
    "x-chart-priority": 60,
    "x-anomaly-enabled": false,
  }),
});

export type WorkloadResult = z.infer<typeof workloadResultSchema>;

const workloadAggregatedFields = {
  avgReadyReplicas: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg ready replicas",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  completeRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Rollout complete",
    "x-chart-unit": "%",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
};

export type WorkloadAggregatedResult = InferAggregatedResult<
  typeof workloadAggregatedFields
>;

/** What this result means to a user: assertable fields, default rules. */
export const workloadResultContract = defineCollectorResult({
  schema: workloadResultSchema,
  assertable: {
    found: { label: "Exists", symptom: "was not found", kind: "boolean" },
    desiredReplicas: { label: "Desired replicas", symptom: "has an unexpected replica target", kind: "number" },
    readyReplicas: { label: "Ready replicas", symptom: "has too few ready replicas", kind: "number" },
    availableReplicas: { label: "Available replicas", symptom: "has too few available replicas", kind: "number" },
    updatedReplicas: { label: "Updated replicas", symptom: "has too few updated replicas", kind: "number" },
    rolloutComplete: { label: "Rollout complete", symptom: "has an unfinished rollout", kind: "boolean" },
    rolloutStatus: {
      label: "Rollout status",
      symptom: "has an unhealthy rollout",
      kind: "enum",
      options: ["complete", "progressing", "stalled", "paused", "missing"],
    },
  },
  defaults: [
    { field: "found", operator: "isTrue" },
    { field: "rolloutComplete", operator: "isTrue" },
  ],
});

/**
 * Readiness and rollout of a Deployment, StatefulSet or DaemonSet. A workload
 * with missing replicas or a stalled rollout is a completed answer; only an
 * API call that could not complete (or was refused) is a transport failure.
 */
export class WorkloadCollector implements CollectorStrategy<
  KubernetesTransportClient,
  WorkloadConfig,
  WorkloadResult,
  typeof workloadAggregatedFields
> {
  id = "workload";
  label = "Workload readiness";
  instanceNoun = { singular: "workload", plural: "workloads" };
  description = "Check a Deployment, StatefulSet or DaemonSet is rolled out and ready";

  supportedPlugins = [kubernetesTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: WorkloadConfig | undefined;
    result: WorkloadResult | undefined;
  }): string | undefined {
    return config?.name ? `${config.kind} ${config.namespace}/${config.name}` : undefined;
  }

  config = new Versioned({ version: 1, schema: workloadConfigSchema });
  result = new Versioned({ version: 1, schema: workloadResultSchema });
  resultContract = workloadResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: workloadAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: WorkloadConfig;
    client: KubernetesTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<WorkloadResult>> {
    const namespace = checkName({ value: config.namespace, label: "Namespace" });
    const name = checkName({ value: config.name, label: "Name" });
    if (!namespace.ok || !name.ok) {
      return {
        result: MISSING_WORKLOAD,
        error: namespace.ok ? (name.ok ? undefined : name.error) : namespace.error,
      };
    }
    const response = await getPath({
      client,
      path: `/apis/apps/v1/namespaces/${namespace.name}/${WORKLOAD_RESOURCE[config.kind]}/${name.name}`,
    });
    if (response.error) return { result: MISSING_WORKLOAD, error: response.error };
    if (response.statusCode === 404) return { result: MISSING_WORKLOAD };
    return { result: summarizeWorkload({ kind: config.kind, body: response.body }) };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: WorkloadAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<WorkloadResult>;
  }): WorkloadAggregatedResult {
    return {
      avgReadyReplicas: mergeAverage({
        existing: existing?.avgReadyReplicas,
        value: run.metadata?.readyReplicas,
      }),
      completeRate: mergeRate({
        existing: existing?.completeRate,
        success: run.metadata?.rolloutComplete,
      }),
    };
  }
}
