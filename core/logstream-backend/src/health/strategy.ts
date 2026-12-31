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
 * The `logstream` health-check strategy. Unlike a network strategy it probes
 * NOTHING: a log stream's health is derived by the collectors from
 * pre-aggregated buckets. `createClient` only resolves the configured stream
 * (a cheap existence check) and hands the collectors a read handle. The single
 * failure mode is a config error - the referenced stream no longer exists -
 * which surfaces as a thrown "connection failure", exactly as the executor
 * expects for an unresolvable target.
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
  LOGSTREAM_STRATEGY_ID as LOGSTREAM_STRATEGY_ID_SHARED,
  logstreamResourceTypes,
  logstreamStreamStoryLink,
} from "@checkstack/logstream-common";
import type * as schema from "../schema";
import type { Storage } from "../storage";
import {
  createDbReader,
  loadStreamHandle,
  type LogStreamHealthReader,
} from "./reader";

/** Strategy id (unqualified). Registered as `logstream.logstream`. */
export const LOGSTREAM_STRATEGY_ID = LOGSTREAM_STRATEGY_ID_SHARED;

// ============================================================================
// CONFIG
// ============================================================================

export const logStreamStrategyConfigSchema = baseStrategyConfigSchema.extend({
  streamId: configString({
    "x-resource": { type: logstreamResourceTypes.stream, action: "read" },
  })
    .min(1)
    .max(MAX_RESOURCE_ID_CHARS)
    .describe("The log stream to evaluate"),
});

export type LogStreamStrategyConfig = z.infer<
  typeof logStreamStrategyConfigSchema
>;

// ============================================================================
// TRANSPORT CLIENT (a read handle, never a probe)
// ============================================================================

/**
 * The "client" the collectors receive. It carries no socket - only the
 * resolved stream id and a windowed read handle. `exec` exists to satisfy the
 * transport contract but is never called (log-stream collectors read via
 * `reader`).
 */
export interface LogStreamHealthClient extends TransportClient<never, never> {
  readonly streamId: string;
  readonly reader: LogStreamHealthReader;
}

/** The logstream strategy plugin, typed by its client; collectors list it. */
export const logstreamTransportPlugin = defineTransportPlugin<LogStreamHealthClient>({
  pluginMetadata,
});

// ============================================================================
// RESULT / AGGREGATION (strategy-level; metrics come from collectors)
// ============================================================================

const logStreamResultSchema = healthResultSchema({
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type LogStreamResult = z.infer<typeof logStreamResultSchema>;

const logStreamAggregatedFields = {
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Config errors",
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
};

type LogStreamAggregatedResult = InferAggregatedResult<
  typeof logStreamAggregatedFields
>;

const SETUP_INSTRUCTIONS = `Select the **log stream** to evaluate. The check reads the logs that
already arrived; it contacts no server.

Every minute is a good start for **How often**. Add the check item **Window
metrics** and a rule on it, for example more than 5 errors in the window, or no
log line for 10 minutes. When many errors arrive at once, the check runs again
within seconds.`;

// ============================================================================
// STRATEGY
// ============================================================================

export class LogStreamHealthStrategy
  extends HealthCheckStrategyBase<
    LogStreamStrategyConfig,
    LogStreamHealthClient,
    LogStreamResult,
    typeof logStreamAggregatedFields
  >
{
  id = LOGSTREAM_STRATEGY_ID;
  transport = logstreamTransportPlugin;
  label = "Log stream";
  description = "Check metrics computed from a log stream over a time window";
  // A well-known category id (see StrategyCategory); the category is an open
  // string, a plugin may add a group of its own (`<pluginId>.<id>` with `categoryLabel`).
  category: StrategyCategory = StrategyCategory.OBSERVABILITY;
  connectionIsTheCheck = false;
  example = "the number of errors in the log";
  setupInstructions = SETUP_INSTRUCTIONS;

  /** The stream the check reads is where to look next: "Open stream" leads the problem page. */
  storyLinks({ config }: { config: Record<string, unknown> }) {
    return typeof config.streamId === "string" && config.streamId
      ? [logstreamStreamStoryLink({ streamId: config.streamId, role: "primary" })]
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

  config: Versioned<LogStreamStrategyConfig> = new Versioned({
    version: 1,
    schema: logStreamStrategyConfigSchema,
  });

  result: Versioned<LogStreamResult> = new Versioned({
    version: 1,
    schema: logStreamResultSchema,
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: logStreamAggregatedFields,
  });

  mergeResult(
    { existing, run: newRun }: { existing: LogStreamAggregatedResult | undefined; run: HealthCheckRunForAggregation<LogStreamResult> },
  ): LogStreamAggregatedResult {
    return {
      errorCount: mergeCounter({ existing: existing?.errorCount, increment: !!newRun.metadata?.error }),
    };
  }

  protected async connect(
    { config: { streamId } }: { config: LogStreamStrategyConfig },
  ): Promise<ConnectedClient<LogStreamHealthClient>> {
    const handle = await loadStreamHandle({ db: this.db, streamId });
    if (!handle) {
      // Config error: the referenced stream was deleted. Treated by the
      // executor as a connection failure (unhealthy) BEFORE assertions run.
      throw new Error(noLongerExistsText({ thing: "log stream" }), {
            cause: { streamId },
          });
    }

    const reader = createDbReader({
      db: this.db,
      storage: this.storage,
      handle,
    });

    const client: LogStreamHealthClient = {
      streamId,
      reader,
      exec(): Promise<never> {
        // Log-stream collectors read via `reader`; there is no command to run.
        return Promise.reject(
          new Error("logstream health client does not support exec()"),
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
