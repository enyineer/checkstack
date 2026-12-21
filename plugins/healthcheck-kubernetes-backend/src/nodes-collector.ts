import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned, configString } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedAverage,
  mergeAverage,
  type CollectorResult,
  type CollectorStrategy,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultArray,
  healthResultNumber,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import { getPath, summarizeNodes } from "./k8s-logic";
import {
  kubernetesTransportPlugin,
  type KubernetesTransportClient,
} from "./transport-client";

const nodesConfigSchema = z.object({
  labelSelector: configString({ "x-templatable": true })
    .max(1024)
    .optional()
    .describe("Only nodes with these labels, e.g. node-role.kubernetes.io/worker. Leave empty for every node.")
    .meta({ title: "Label selector" }),
});

export type NodesConfig = z.infer<typeof nodesConfigSchema>;

const nodesResultSchema = healthResultSchema({
  nodeCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Nodes",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  readyCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Ready nodes",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  notReadyCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Not ready nodes",
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
  notReadyNodes: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "Not ready node names",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  unschedulableCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Cordoned nodes",
    "x-chart-priority": 50,
    "x-anomaly-enabled": false,
  }),
  pressureCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Nodes under pressure",
    "x-chart-priority": 60,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
});

export type NodesResult = z.infer<typeof nodesResultSchema>;

const nodesAggregatedFields = {
  avgNotReady: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg not ready nodes",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
};

export type NodesAggregatedResult = InferAggregatedResult<typeof nodesAggregatedFields>;

const EMPTY_NODES: NodesResult = {
  nodeCount: 0,
  readyCount: 0,
  notReadyCount: 0,
  notReadyNodes: [],
  unschedulableCount: 0,
  pressureCount: 0,
};

/** What this result means to a user: assertable fields, default rules. */
export const nodesResultContract = defineCollectorResult({
  schema: nodesResultSchema,
  assertable: {
    nodeCount: { label: "Nodes", symptom: "has an unexpected number of nodes", kind: "number" },
    readyCount: { label: "Ready nodes", symptom: "has too few ready members", kind: "number" },
    notReadyCount: { label: "Not ready nodes", symptom: "has members that are not ready", kind: "number" },
    notReadyNodes: { label: "Not ready node names", symptom: "has nodes that are not ready", kind: "list" },
    unschedulableCount: { label: "Cordoned nodes", symptom: "has cordoned nodes", kind: "number" },
    pressureCount: { label: "Nodes under pressure", symptom: "has nodes under pressure", kind: "number" },
  },
  defaults: [{ field: "notReadyCount", operator: "equals", value: 0, expectedType: "number" }],
});

/** Node readiness, cordons and memory, disk and PID pressure. */
export class NodesCollector implements CollectorStrategy<
  KubernetesTransportClient,
  NodesConfig,
  NodesResult,
  typeof nodesAggregatedFields
> {
  id = "nodes";
  label = "Node readiness";
  instanceNoun = { singular: "node", plural: "nodes" };
  description = "Check cluster nodes are ready and under no pressure";

  supportedPlugins = [kubernetesTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: NodesConfig | undefined;
    result: NodesResult | undefined;
  }): string | undefined {
    return config?.labelSelector ? `Nodes ${config.labelSelector}` : "All nodes";
  }

  config = new Versioned({ version: 1, schema: nodesConfigSchema });
  result = new Versioned({ version: 1, schema: nodesResultSchema });
  resultContract = nodesResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: nodesAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: NodesConfig;
    client: KubernetesTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<NodesResult>> {
    const response = await getPath({
      client,
      path: "/api/v1/nodes",
      query: {
        limit: "500",
        ...(config.labelSelector?.trim()
          ? { labelSelector: config.labelSelector.trim() }
          : {}),
      },
    });
    if (response.error) return { result: EMPTY_NODES, error: response.error };
    return { result: summarizeNodes({ body: response.body }) };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: NodesAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<NodesResult>;
  }): NodesAggregatedResult {
    return {
      avgNotReady: mergeAverage({
        existing: existing?.avgNotReady,
        value: run.metadata?.notReadyCount,
      }),
    };
  }
}
