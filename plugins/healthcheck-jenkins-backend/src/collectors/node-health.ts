import { z } from "zod";
import { defineCollectorResult, Versioned } from "@checkstack/common";
import { MAX_IDENTIFIER_CHARS } from "@checkstack/backend-api";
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
  quoteInstanceValue,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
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

const nodeHealthConfigSchema = z.object({
  nodeName: z
    .string()
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe("Specific node name to check (leave empty for all nodes)"),
});

export type NodeHealthConfig = z.infer<typeof nodeHealthConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const nodeHealthResultSchema = z.object({
  // Near-constant echo of cluster size. A baseline over a constant is
  // meaningless and only fires on the tiniest jitter (e.g. a node added).
  totalNodes: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Total nodes",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  // Cluster-wide online/offline counts drift with scaling and sit on a
  // near-constant (often near-zero) baseline, which is a poor fit for
  // learned anomaly detection. Node-down is surfaced via the per-node
  // nodeOffline dominance signal and the run-level error instead.
  onlineNodes: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Online nodes",
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "up",
  }),
  offlineNodes: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Offline nodes",
    "x-anomaly-enabled": false,
    "x-chart-priority": 20,
    "x-chart-good-direction": "down",
  }),
  // Raw executor work counts swing with load and cluster size; the
  // utilization percentage below is the stable saturation signal.
  busyExecutors: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Busy executors",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  idleExecutors: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Idle executors",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  // Echo of provisioned capacity; near-constant, no meaningful baseline.
  totalExecutors: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Total executors",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  // Saturation expressed as a percentage: stable, bounded, maps to a real
  // capacity problem. Kept enabled with a confirmation window and an
  // absolute floor of a few percent.
  executorUtilization: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Executor utilization",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 10,
  }),
  // For single node mode
  nodeDisplayName: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Node name",
    "x-anomaly-enabled": false,
  }).optional(),
  nodeOffline: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Node offline",
    "x-chart-true-label": "offline",
    "x-chart-false-label": "online",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 20,
  }).optional(),
  nodeOfflineReason: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Offline reason",
    "x-anomaly-enabled": false,
  }).optional(),
});

export type NodeHealthResult = z.infer<typeof nodeHealthResultSchema>;

// Aggregated result fields definition
const nodeHealthAggregatedFields = {
  // Online-node counts drift with cluster scaling and have no stable
  // baseline; node availability is covered by the per-node dominance signal.
  avgOnlineNodes: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg online nodes",
    "x-anomaly-enabled": false,
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
  }),
  avgUtilization: aggregatedAverage({
    "x-chart-type": "gauge",
    "x-chart-label": "Avg utilization",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 10,
  }),
  minOnlineNodes: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Min online nodes",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "up",
  }),
};

// Type inferred from field definitions
export type NodeHealthAggregatedResult = InferAggregatedResult<
  typeof nodeHealthAggregatedFields
>;

// ============================================================================
// NODE HEALTH COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const nodeHealthResultContract = defineCollectorResult({
  schema: nodeHealthResultSchema,
  assertable: {
    totalNodes: { label: "Total nodes", symptom: "has an unexpected number of nodes", kind: "number" },
    onlineNodes: { label: "Online nodes", symptom: "has too few online nodes", kind: "number" },
    offlineNodes: { label: "Offline nodes", symptom: "has offline nodes", kind: "number" },
    busyExecutors: { label: "Busy executors", symptom: "has too many busy executors", kind: "number" },
    idleExecutors: { label: "Idle executors", symptom: "has too few idle executors", kind: "number" },
    totalExecutors: { label: "Total executors", symptom: "has an unexpected number of executors", kind: "number" },
    executorUtilization: { label: "Executor utilization", symptom: "has overloaded executors", kind: "percent", unit: "%" },
    nodeDisplayName: { label: "Node name", symptom: "has an unexpected node name", kind: "string" },
    nodeOffline: { label: "Node offline", symptom: "is offline", kind: "boolean" },
    nodeOfflineReason: { label: "Offline reason", symptom: "is offline for an unexpected reason", kind: "string" },
  },
  defaults: [
    { field: "offlineNodes", operator: "equals", value: 0, expectedType: "number", severity: "degraded" },
  ],
});

/**
 * Collector for Jenkins node/agent health.
 * Monitors node availability and executor utilization.
 */
export class NodeHealthCollector implements CollectorStrategy<
  JenkinsTransportClient,
  NodeHealthConfig,
  NodeHealthResult,
  typeof nodeHealthAggregatedFields
> {
  id = "node-health";
  label = "Node health";
  instanceNoun = { singular: "node", plural: "nodes" };
  description = "Monitor Jenkins agent/node availability and executor usage";

  supportedPlugins = [jenkinsTransportPlugin];
  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: NodeHealthConfig | undefined;
    result: NodeHealthResult | undefined;
  }): string | undefined {
    if (!config) return undefined;
    const quoted = quoteInstanceValue({ value: config.nodeName });
    return quoted ? `Node ${quoted}` : "All nodes";
  }

  config = new Versioned({ version: 1, schema: nodeHealthConfigSchema });
  result = new Versioned({ version: 1, schema: nodeHealthResultSchema });
  resultContract = nodeHealthResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: nodeHealthAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: NodeHealthConfig;
    client: JenkinsTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<NodeHealthResult>> {
    // If checking a specific node
    if (config.nodeName) {
      return this.executeForSingleNode(config.nodeName, client);
    }

    // Otherwise, get all nodes
    return this.executeForAllNodes(client);
  }

  private async executeForSingleNode(
    nodeName: string,
    client: JenkinsTransportClient,
  ): Promise<CollectorResult<NodeHealthResult>> {
    const encodedName = encodeURIComponent(nodeName);
    const response = await client.exec({
      path: `/computer/${encodedName}/api/json`,
      query: {
        tree: "displayName,offline,offlineCauseReason,numExecutors,temporarilyOffline,executors[currentExecutable[url]]",
      },
    });

    if (response.error) {
      return {
        result: {
          totalNodes: 0,
          onlineNodes: 0,
          offlineNodes: 0,
          busyExecutors: 0,
          idleExecutors: 0,
          totalExecutors: 0,
          executorUtilization: 0,
        },
        error: response.error,
      };
    }

    const data = response.data as {
      displayName?: string;
      offline?: boolean;
      offlineCauseReason?: string;
      numExecutors?: number;
      temporarilyOffline?: boolean;
      executors?: { currentExecutable?: unknown }[];
    };

    const isOffline = data.offline ?? false;
    const numExecutors = data.numExecutors ?? 0;
    // `idle` only says whether ANY executor works: count them.
    const busyExecutors = isOffline
      ? 0
      : (data.executors ?? []).filter((executor) => executor.currentExecutable)
          .length;
    const idleExecutors = numExecutors - busyExecutors;

    const result: NodeHealthResult = {
      totalNodes: 1,
      onlineNodes: isOffline ? 0 : 1,
      offlineNodes: isOffline ? 1 : 0,
      busyExecutors,
      idleExecutors,
      totalExecutors: numExecutors,
      executorUtilization:
        numExecutors > 0 ? Math.round((busyExecutors / numExecutors) * 100) : 0,
      nodeDisplayName: data.displayName,
      nodeOffline: isOffline,
      nodeOfflineReason: data.offlineCauseReason,
    };

    return {
      result,
    };
  }

  private async executeForAllNodes(
    client: JenkinsTransportClient,
  ): Promise<CollectorResult<NodeHealthResult>> {
    const response = await client.exec({
      path: "/computer/api/json",
      query: {
        tree: "busyExecutors,computer[displayName,offline,numExecutors,idle],totalExecutors",
      },
    });

    if (response.error) {
      return {
        result: {
          totalNodes: 0,
          onlineNodes: 0,
          offlineNodes: 0,
          busyExecutors: 0,
          idleExecutors: 0,
          totalExecutors: 0,
          executorUtilization: 0,
        },
        error: response.error,
      };
    }

    const data = response.data as {
      busyExecutors?: number;
      totalExecutors?: number;
      computer?: Array<{
        displayName?: string;
        offline?: boolean;
        numExecutors?: number;
        idle?: boolean;
      }>;
    };

    const nodes = data.computer || [];
    const onlineNodes = nodes.filter((n) => !n.offline).length;
    const offlineNodes = nodes.filter((n) => n.offline).length;
    const totalExecutors = data.totalExecutors ?? 0;
    const busyExecutors = data.busyExecutors ?? 0;
    const idleExecutors = totalExecutors - busyExecutors;

    const result: NodeHealthResult = {
      totalNodes: nodes.length,
      onlineNodes,
      offlineNodes,
      busyExecutors,
      idleExecutors,
      totalExecutors,
      executorUtilization:
        totalExecutors > 0
          ? Math.round((busyExecutors / totalExecutors) * 100)
          : 0,
    };

    // Offline nodes are an ASSERTABLE METRIC (`offlineNodes`, `onlineNodes`),
    // NOT a collector failure: the request to Jenkins completed successfully
    // and we got the node list back. Whether some nodes being offline makes the
    // check unhealthy is the user's decision via assertions (e.g.
    // "offlineNodes equals 0"). Only a real transport failure (the request to
    // Jenkins could not complete - handled in the `response.error` branch
    // above) fails the collector.
    return {
      result,
    };
  }

  mergeResult(
    { existing, run }: { existing: NodeHealthAggregatedResult | undefined; run: HealthCheckRunForAggregation<NodeHealthResult> },
  ): NodeHealthAggregatedResult {
    const metadata = run.metadata;

    return {
      avgOnlineNodes: mergeAverage(
        { existing: existing?.avgOnlineNodes, value: metadata?.onlineNodes },
      ),
      avgUtilization: mergeAverage(
        { existing: existing?.avgUtilization, value: metadata?.executorUtilization },
      ),
      minOnlineNodes: mergeMinMax(
        { existing: existing?.minOnlineNodes, value: metadata?.onlineNodes },
      ),
    };
  }
}
