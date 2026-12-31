import { z } from "zod";
import {
  MAX_RESOURCE_ID_CHARS,
  defineTransportPlugin,
  Versioned,
  configString,
  type TransportClient,
  noLongerExistsText,
} from "@checkstack/common";
/**
 * The `tracestream` health-check strategy. Unlike a network strategy it probes
 * NOTHING: a trace stream's health is derived by the collectors from
 * pre-aggregated buckets / summaries. `createClient` only resolves the configured
 * stream (a cheap existence check) and hands the collectors a read handle. The
 * single failure mode is a config error - the referenced stream no longer exists
 * - which surfaces as a thrown "connection failure", exactly as the executor
 * expects for an unresolvable target. Mirrors logstream's health strategy.
 */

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
  TRACESTREAM_STRATEGY_ID as TRACESTREAM_STRATEGY_ID_SHARED,
  tracestreamResourceTypes,
  tracestreamStreamStoryLink,
} from "@checkstack/tracestream-common";
import type { Storage } from "../storage";
import {
  createStorageReader,
  loadStreamHandle,
  type TraceStreamHealthReader,
} from "./reader";

/** Strategy id (unqualified). Registered as `tracestream.tracestream`. */
export const TRACESTREAM_STRATEGY_ID = TRACESTREAM_STRATEGY_ID_SHARED;

// ============================================================================
// CONFIG
// ============================================================================

export const traceStreamStrategyConfigSchema = baseStrategyConfigSchema.extend({
  streamId: configString({
    "x-resource": { type: tracestreamResourceTypes.stream, action: "read" },
  })
    .min(1)
    .max(MAX_RESOURCE_ID_CHARS)
    .describe("The trace stream to evaluate"),
});

export type TraceStreamStrategyConfig = z.infer<
  typeof traceStreamStrategyConfigSchema
>;

// ============================================================================
// TRANSPORT CLIENT (a read handle, never a probe)
// ============================================================================

/**
 * The "client" the collectors receive. It carries no socket - only the resolved
 * stream id and a windowed read handle. `exec` exists to satisfy the transport
 * contract but is never called (trace-stream collectors read via `reader`).
 */
export interface TraceStreamHealthClient extends TransportClient<never, never> {
  readonly streamId: string;
  readonly reader: TraceStreamHealthReader;
}

/** The tracestream strategy plugin, typed by its client; collectors list it. */
export const tracestreamTransportPlugin = defineTransportPlugin<TraceStreamHealthClient>({
  pluginMetadata,
});

// ============================================================================
// RESULT / AGGREGATION (strategy-level; metrics come from collectors)
// ============================================================================

const traceStreamResultSchema = healthResultSchema({
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type TraceStreamResult = z.infer<typeof traceStreamResultSchema>;

const traceStreamAggregatedFields = {
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Config errors",
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
};

type TraceStreamAggregatedResult = InferAggregatedResult<
  typeof traceStreamAggregatedFields
>;

const SETUP_INSTRUCTIONS = `Select the **trace stream** to evaluate. The check reads the traces that
already arrived; it contacts no server.

Every minute is a good start for **How often**. Add the check item **Window
metrics** and a rule on it, for example more than 5 failed spans in the window,
or no trace for 10 minutes. Add **Operation latency** to watch how long one
operation of a service takes. When many errors arrive at once, the check runs
again within seconds.`;

// ============================================================================
// STRATEGY
// ============================================================================

export class TraceStreamHealthStrategy
  extends HealthCheckStrategyBase<
    TraceStreamStrategyConfig,
    TraceStreamHealthClient,
    TraceStreamResult,
    typeof traceStreamAggregatedFields
  >
{
  id = TRACESTREAM_STRATEGY_ID;
  transport = tracestreamTransportPlugin;
  label = "Trace stream";
  description = "Check metrics computed from a trace stream over a time window";
  // A well-known category id (see StrategyCategory); the category is an open
  // string, a plugin may add a group of its own (`<pluginId>.<id>` with `categoryLabel`).
  category: StrategyCategory = StrategyCategory.OBSERVABILITY;
  connectionIsTheCheck = false;
  example = "the error rate of a service";
  setupInstructions = SETUP_INSTRUCTIONS;

  /** The stream the check reads is where to look next: "Open stream" leads the problem page. */
  storyLinks({ config }: { config: Record<string, unknown> }) {
    return typeof config.streamId === "string" && config.streamId
      ? [tracestreamStreamStoryLink({ streamId: config.streamId, role: "primary" })]
      : [];
  }

  private readonly storage: Storage;

  constructor({ storage }: { storage: Storage }) {
    super();
    this.storage = storage;
  }

  config: Versioned<TraceStreamStrategyConfig> = new Versioned({
    version: 1,
    schema: traceStreamStrategyConfigSchema,
  });

  result: Versioned<TraceStreamResult> = new Versioned({
    version: 1,
    schema: traceStreamResultSchema,
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: traceStreamAggregatedFields,
  });

  mergeResult(
    { existing, run: newRun }: { existing: TraceStreamAggregatedResult | undefined; run: HealthCheckRunForAggregation<TraceStreamResult> },
  ): TraceStreamAggregatedResult {
    return {
      errorCount: mergeCounter({ existing: existing?.errorCount, increment: !!newRun.metadata?.error }),
    };
  }

  protected async connect(
    { config: { streamId } }: { config: TraceStreamStrategyConfig },
  ): Promise<ConnectedClient<TraceStreamHealthClient>> {
    const handle = await loadStreamHandle({ storage: this.storage, streamId });
    if (!handle) {
      // Config error: the referenced stream was deleted. Treated by the executor
      // as a connection failure (unhealthy) BEFORE assertions run.
      throw new Error(noLongerExistsText({ thing: "trace stream" }), {
            cause: { streamId },
          });
    }

    const reader = createStorageReader({ storage: this.storage, handle });

    const client: TraceStreamHealthClient = {
      streamId,
      reader,
      exec(): Promise<never> {
        // Trace-stream collectors read via `reader`; there is no command to run.
        return Promise.reject(
          new Error("tracestream health client does not support exec()"),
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
