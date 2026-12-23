import { z } from "zod";
import {
  MAX_RESOURCE_ID_CHARS,
  defineTransportPlugin,
  Versioned,
  configString,
  type TransportClient,
} from "@checkstack/common";
/**
 * The `metricstream` health-check strategy. Like the log-stream strategy it
 * probes NOTHING: a metric stream's health is derived by the `metric-window`
 * collector from pre-aggregated buckets. `createClient` only resolves the
 * configured stream (a cheap existence check) and hands the collector a read
 * handle. The single failure mode is a config error - the referenced stream no
 * longer exists - which surfaces as a thrown "connection failure", exactly as
 * the executor expects for an unresolvable target.
 */

import { type SafeDatabase } from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedCounter,
  mergeCounter,
  baseStrategyConfigSchema,
  type ConnectedClient,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultString,
  healthResultSchema,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  pluginMetadata,
  METRICSTREAM_STRATEGY_ID,
  metricstreamResourceTypes,
  metricstreamStreamStoryLink,
} from "@checkstack/metricstream-common";
import type * as schema from "../schema";
import type { Storage } from "../storage";
import {
  createDbReader,
  loadStreamHandle,
  type MetricStreamHealthReader,
} from "./reader";

// ============================================================================
// CONFIG
// ============================================================================

export const metricStreamStrategyConfigSchema = baseStrategyConfigSchema.extend({
  streamId: configString({
    "x-resource": { type: metricstreamResourceTypes.stream, action: "read" },
  })
    .min(1)
    .max(MAX_RESOURCE_ID_CHARS)
    .describe("The metric stream to evaluate"),
});

export type MetricStreamStrategyConfig = z.infer<
  typeof metricStreamStrategyConfigSchema
>;

// ============================================================================
// TRANSPORT CLIENT (a read handle, never a probe)
// ============================================================================

/**
 * The "client" the collector receives. It carries no socket - only the resolved
 * stream id and a windowed read handle. `exec` exists to satisfy the transport
 * contract but is never called (the metric-window collector reads via `reader`).
 */
export interface MetricStreamHealthClient extends TransportClient<never, never> {
  readonly streamId: string;
  readonly reader: MetricStreamHealthReader;
}

/** The metricstream strategy plugin, typed by its client; collectors list it. */
export const metricstreamTransportPlugin = defineTransportPlugin<MetricStreamHealthClient>({
  pluginMetadata,
});

// ============================================================================
// RESULT / AGGREGATION (strategy-level; the metrics come from the collector)
// ============================================================================

const metricStreamResultSchema = healthResultSchema({
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type MetricStreamResult = z.infer<typeof metricStreamResultSchema>;

const metricStreamAggregatedFields = {
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Config errors",
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
};

type MetricStreamAggregatedResult = InferAggregatedResult<
  typeof metricStreamAggregatedFields
>;

const SETUP_INSTRUCTIONS = `Select the **metric stream** to evaluate. This check does not probe anything -
it reads the stream's pre-aggregated metric buckets each tick.

Set the check **interval** to the cadence you want the metrics evaluated at
(60s is a good default). Add the **Metric window** collector, pick a metric
(and optionally exact-match label filters), and assert on its fields, e.g.
\`avgValue < 500\` over the window, \`ratePerSecond > 100\` for a counter, or
\`secondsSinceLastSample < 600\` to alert when a metric goes stale.`;

// ============================================================================
// STRATEGY
// ============================================================================

export class MetricStreamHealthStrategy
  extends HealthCheckStrategyBase<
    MetricStreamStrategyConfig,
    MetricStreamHealthClient,
    MetricStreamResult,
    typeof metricStreamAggregatedFields
  >
{
  id = METRICSTREAM_STRATEGY_ID;
  transport = metricstreamTransportPlugin;
  label = "Metric stream";
  description = "Check metrics computed from a metric stream over a time window";
  // A well-known category id (see StrategyCategory); the category is an open
  // string, a plugin may add a group of its own (`<pluginId>.<id>` with `categoryLabel`).
  category: StrategyCategory = StrategyCategory.OBSERVABILITY;
  setupInstructions = SETUP_INSTRUCTIONS;

  /** The stream the check reads is where to look next: "Open stream" leads the problem page. */
  storyLinks({ config }: { config: Record<string, unknown> }) {
    return typeof config.streamId === "string" && config.streamId
      ? [metricstreamStreamStoryLink({ streamId: config.streamId, role: "primary" })]
      : [];
  }

  private readonly db: SafeDatabase<typeof schema>;
  private readonly storage: Storage;

  constructor({
    db,
    storage,
  }: {
    db: SafeDatabase<typeof schema>;
    storage: Storage;
  }) {
    super();
    this.db = db;
    this.storage = storage;
  }

  config: Versioned<MetricStreamStrategyConfig> = new Versioned({
    version: 1,
    schema: metricStreamStrategyConfigSchema,
  });

  result: Versioned<MetricStreamResult> = new Versioned({
    version: 1,
    schema: metricStreamResultSchema,
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: metricStreamAggregatedFields,
  });

  mergeResult(
    { existing, run: newRun }: { existing: MetricStreamAggregatedResult | undefined; run: HealthCheckRunForAggregation<MetricStreamResult> },
  ): MetricStreamAggregatedResult {
    return {
      errorCount: mergeCounter({ existing: existing?.errorCount, increment: !!newRun.metadata?.error }),
    };
  }

  protected async connect(
    { config: { streamId } }: { config: MetricStreamStrategyConfig },
  ): Promise<ConnectedClient<MetricStreamHealthClient>> {
    const handle = await loadStreamHandle({ db: this.db, streamId });
    if (!handle) {
      // Config error: the referenced stream was deleted. Treated by the
      // executor as a connection failure (unhealthy) BEFORE assertions run.
      throw new Error(`Metric stream not found: ${streamId}`);
    }

    const reader = createDbReader({
      db: this.db,
      storage: this.storage,
      handle,
    });

    const client: MetricStreamHealthClient = {
      streamId,
      reader,
      exec(): Promise<never> {
        return Promise.reject(
          new Error("metricstream health client does not support exec()"),
        );
      },
    };

    return {
      client,
      close: async () => {
        // Read handle over a shared pool; nothing to release.
      },
    };
  }
}
