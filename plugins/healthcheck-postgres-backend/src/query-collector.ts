import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import {
  Versioned,
  configString,
  MAX_COMMAND_CHARS,
} from "@checkstack/backend-api";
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
  firstScriptLine,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultBoolean,
  healthResultString,
  healthResultSchema, sqlResultGridViewer, serializeSqlRows } from "@checkstack/healthcheck-common";
import {
  postgresTransportPlugin,
  type PostgresTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const queryConfigSchema = z.object({
  // Templatable: supports `{{ environment.query }}` so one config covers N
  // environments. `.min(1)` still guards the STORED value (a `{{ }}` template is
  // non-empty); the CONCRETE rendered query is re-checked POST-RENDER in
  // `execute` because an empty render must not run as a successful query.
  query: configString({ "x-templatable": true })
    .min(1)
    .max(MAX_COMMAND_CHARS)
    .default("SELECT 1")
    .describe(
      "SQL query to execute. Supports templating, e.g. {{ environment.query }}",
    ),
});

export type QueryConfig = z.infer<typeof queryConfigSchema>;

/**
 * Post-render validator for the rendered `query`. An empty render (e.g. an
 * env-less run resolving `{{ environment.query }}` to "") is a config error
 * that prevents the probe - transport-failure semantics - not a healthy empty
 * query.
 */
const renderedQuerySchema = z.string().trim().min(1);

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const queryResultSchema = healthResultSchema({
  rowCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Row count",
    // Row counts of arbitrary user-supplied SQL have no stable, universal
    // baseline (a JOIN, a COUNT(*), a paginated SELECT all behave wildly
    // differently) and no inherent good/bad direction. Baselining this would
    // fire on routine data growth, so it is off by default. Still chartable
    // and opt-in per check.
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
  }),
  executionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Execution time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  success: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Success",
    "x-chart-true-label": "successful",
    "x-chart-false-label": "failing",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-good-direction": "up",
  }),
  /**
   * The first rows the query returned (JSON text, at most 50 rows).
   * Ephemeral: captured with the run for the result grid, never stored.
   */
  rows: healthResultString({
    "x-chart-label": "Rows",
    "x-ephemeral": true,
  }).optional(),
});

export type QueryResult = z.infer<typeof queryResultSchema>;

// Aggregated result fields definition
const queryAggregatedFields = {
  avgExecutionTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg execution time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Latency saturation signal. Err wider and require sustained drift plus a
    // practical floor so a fast query is not flagged on sub-perceptible jitter.
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    // Availability percent. Require a few consecutive degraded buckets and a
    // meaningful absolute drop so a single transient failure does not alert.
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
};

// Type inferred from field definitions
export type QueryAggregatedResult = InferAggregatedResult<
  typeof queryAggregatedFields
>;

// ============================================================================
// QUERY COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const queryResultContract = defineCollectorResult({
  schema: queryResultSchema,
  assertable: {
    rowCount: { label: "Row count", symptom: "returned an unexpected number of rows", kind: "number" },
    executionTimeMs: { label: "Execution time", symptom: "ran too long", kind: "duration", unit: "ms" },
    success: { label: "Success", symptom: "could not run the query", kind: "boolean" },
    rows: {
      label: "Returned rows",
      symptom: "returned unexpected rows",
      kind: "json",
      description: "The first 50 rows as JSON; use a JSONPath like $[0].status",
    },
  },
  viewer: sqlResultGridViewer,
});

/**
 * Built-in PostgreSQL query collector.
 * Executes SQL queries and checks results.
 */
export class QueryCollector implements CollectorStrategy<
  PostgresTransportClient,
  QueryConfig,
  QueryResult,
  typeof queryAggregatedFields
> {
  id = "query";
  label = "SQL query";
  instanceNoun = { singular: "query", plural: "queries" };
  description = "Execute a SQL query and check the result";

  supportedPlugins = [postgresTransportPlugin];

  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: QueryConfig | undefined;
    result: QueryResult | undefined;
  }): string | undefined {
    const quoted = quoteInstanceValue({ value: firstScriptLine({ script: config?.query }) });
    return quoted ? `Query ${quoted}` : undefined;
  }

  config = new Versioned({ version: 1, schema: queryConfigSchema });
  result = new Versioned({ version: 1, schema: queryResultSchema });
  resultContract = queryResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: queryAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: QueryConfig;
    client: PostgresTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<QueryResult>> {
    const startTime = Date.now();

    // Post-render guard: `query` is a templatable string, so the concrete value
    // is re-validated here after the executor rendered `{{ environment.* }}`.
    // An empty render is a config error - fail as a transport failure rather
    // than running (and "succeeding" at) an empty query.
    const query = renderedQuerySchema.safeParse(config.query);
    if (!query.success) {
      return {
        result: {
          rowCount: 0,
          executionTimeMs: Date.now() - startTime,
          success: false,
        },
        error: `Rendered query is empty: ${JSON.stringify(config.query)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      };
    }

    const response = await client.exec({ query: query.data });
    const executionTimeMs = Date.now() - startTime;

    return {
      result: {
        rowCount: response.rowCount,
        executionTimeMs,
        success: !response.error,
        ...(response.rows && response.rows.length > 0
          ? { rows: serializeSqlRows({ rows: response.rows }) }
          : {}),
      },
      error: response.error,
    };
  }

  mergeResult(
    { existing, run }: { existing: QueryAggregatedResult | undefined; run: HealthCheckRunForAggregation<QueryResult> },
  ): QueryAggregatedResult {
    const metadata = run.metadata;

    return {
      avgExecutionTimeMs: mergeAverage(
        { existing: existing?.avgExecutionTimeMs, value: metadata?.executionTimeMs },
      ),
      successRate: mergeRate({ existing: existing?.successRate, success: metadata?.success }),
    };
  }
}
