import { z } from "zod";
import { defineCollectorResult, field } from "@checkstack/common";
import { Versioned, configString } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  mergeAverage,
  mergeMinMax,
  type CollectorResult,
  type CollectorStrategy,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultArray,
  healthResultBoolean,
  healthResultNumber,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import { checkName, getPath, summarizePods } from "./k8s-logic";
import {
  kubernetesTransportPlugin,
  type KubernetesTransportClient,
} from "./transport-client";

/** Pods read per run; a longer list sets `truncated`. */
const POD_LIMIT = 500;

const podsConfigSchema = z.object({
  namespace: configString({ "x-templatable": true })
    .max(63)
    .optional()
    .describe("Namespace to look in. Leave empty for all namespaces. Supports templating, e.g. {{ environment.namespace }}")
    .meta({ title: "Namespace" }),
  labelSelector: configString({ "x-templatable": true })
    .max(1024)
    .optional()
    .describe("Label selector, e.g. app=api,tier=web. Leave empty for every pod in the namespace.")
    .meta({ title: "Label selector" }),
  restartWindowMinutes: field
    .duration({
      label: "Recent restart window",
      description: "Count container restarts that happened within this long ago",
      storedAs: "min",
      min: "1m",
      max: "7d",
      integer: true,
    })
    .default(60),
});

export type PodsConfig = z.infer<typeof podsConfigSchema>;

const podsResultSchema = healthResultSchema({
  podCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Pods",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  readyCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Ready pods",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  notReadyCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Not ready pods",
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
  notReadyPods: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "Not ready pod names",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  pendingCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Pending pods",
    "x-chart-priority": 50,
    "x-anomaly-enabled": false,
  }),
  failedCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Failed pods",
    "x-chart-priority": 60,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  totalRestarts: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Total restarts",
    "x-chart-priority": 70,
    "x-anomaly-enabled": false,
  }),
  maxRestarts: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Most restarts of one pod",
    "x-chart-priority": 80,
    "x-anomaly-enabled": false,
  }),
  recentRestarts: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Recent restarts",
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
  crashLoopingCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Crash-looping pods",
    "x-chart-priority": 100,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  oomKilledRecentCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Recent OOM kills",
    "x-chart-priority": 110,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  truncated: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "List capped",
    "x-chart-true-label": "capped",
    "x-chart-false-label": "complete",
    "x-chart-priority": 120,
    "x-anomaly-enabled": false,
  }),
});

export type PodsResult = z.infer<typeof podsResultSchema>;

const podsAggregatedFields = {
  avgNotReady: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg not ready pods",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  maxRecentRestarts: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Recent restarts",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }),
};

export type PodsAggregatedResult = InferAggregatedResult<typeof podsAggregatedFields>;

const EMPTY_PODS: PodsResult = {
  podCount: 0,
  readyCount: 0,
  notReadyCount: 0,
  notReadyPods: [],
  pendingCount: 0,
  failedCount: 0,
  totalRestarts: 0,
  maxRestarts: 0,
  recentRestarts: 0,
  crashLoopingCount: 0,
  oomKilledRecentCount: 0,
  truncated: false,
};

/** What this result means to a user: assertable fields, default rules. */
export const podsResultContract = defineCollectorResult({
  schema: podsResultSchema,
  assertable: {
    podCount: { label: "Pods", symptom: "has an unexpected number of pods", kind: "number" },
    readyCount: { label: "Ready pods", symptom: "has too few ready members", kind: "number" },
    notReadyCount: { label: "Not ready pods", symptom: "has members that are not ready", kind: "number" },
    notReadyPods: { label: "Not ready pod names", symptom: "has pods that are not ready", kind: "list" },
    pendingCount: { label: "Pending pods", symptom: "has pods stuck pending", kind: "number" },
    failedCount: { label: "Failed pods", symptom: "has failed pods", kind: "number" },
    totalRestarts: { label: "Total restarts", symptom: "restarted too often", kind: "number" },
    maxRestarts: { label: "Most restarts of one pod", symptom: "has a pod that restarted too often", kind: "number" },
    recentRestarts: { label: "Recent restarts", symptom: "restarted recently", kind: "number" },
    crashLoopingCount: { label: "Crash-looping pods", symptom: "has crash-looping pods", kind: "number" },
    oomKilledRecentCount: { label: "Recent OOM kills", symptom: "had pods killed for running out of memory", kind: "number" },
    truncated: { label: "List capped", symptom: "returned more than could be listed", kind: "boolean" },
  },
  defaults: [
    { field: "notReadyCount", operator: "equals", value: 0, expectedType: "number" },
    { field: "crashLoopingCount", operator: "equals", value: 0, expectedType: "number" },
  ],
});

/**
 * Pod health for a label selector: readiness, restarts, crash loops and OOM
 * kills. Restart counts are cumulative, so "recent restarts" counts containers
 * whose last termination falls in the configured window (state-free).
 */
export class PodsCollector implements CollectorStrategy<
  KubernetesTransportClient,
  PodsConfig,
  PodsResult,
  typeof podsAggregatedFields
> {
  id = "pods";
  label = "Pod health";
  instanceNoun = { singular: "pod", plural: "pods" };
  description = "Check pods matching a label are ready and not restarting";

  supportedPlugins = [kubernetesTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: PodsConfig | undefined;
    result: PodsResult | undefined;
  }): string | undefined {
    if (!config) return undefined;
    const where = config.namespace ? `${config.namespace}` : "all namespaces";
    return config.labelSelector ? `Pods ${config.labelSelector} in ${where}` : `Pods in ${where}`;
  }

  config = new Versioned({ version: 1, schema: podsConfigSchema });
  result = new Versioned({ version: 1, schema: podsResultSchema });
  resultContract = podsResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: podsAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: PodsConfig;
    client: KubernetesTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<PodsResult>> {
    let path = "/api/v1/pods";
    if (config.namespace?.trim()) {
      const namespace = checkName({ value: config.namespace, label: "Namespace" });
      if (!namespace.ok) return { result: EMPTY_PODS, error: namespace.error };
      path = `/api/v1/namespaces/${namespace.name}/pods`;
    }
    const response = await getPath({
      client,
      path,
      query: {
        limit: String(POD_LIMIT),
        ...(config.labelSelector?.trim()
          ? { labelSelector: config.labelSelector.trim() }
          : {}),
      },
    });
    if (response.error) return { result: EMPTY_PODS, error: response.error };
    return {
      result: {
        ...summarizePods({
          body: response.body,
          restartWindowMinutes: config.restartWindowMinutes,
        }),
        truncated: response.truncated ?? false,
      },
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: PodsAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<PodsResult>;
  }): PodsAggregatedResult {
    return {
      avgNotReady: mergeAverage({
        existing: existing?.avgNotReady,
        value: run.metadata?.notReadyCount,
      }),
      maxRecentRestarts: mergeMinMax({
        existing: existing?.maxRecentRestarts,
        value: run.metadata?.recentRestarts,
      }),
    };
  }
}
