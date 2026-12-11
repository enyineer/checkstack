import type {
  CollectorResultContract,
  RegistryDefinition,
  TransportPluginRef,
} from "@checkstack/common";
import type { TransportClient } from "./transport-client";
import type { Versioned } from "./config-versioning";
import type { HealthCheckRunForAggregation } from "./health-check";
import type {
  VersionedAggregated,
  AggregatedResultShape,
  InferAggregatedResult,
} from "./aggregated-result";

/**
 * The aggregate a collector folds runs into: inferred from its
 * `aggregatedResult` fields, or a plain record for the erased registry form
 * (`AggregatedResultShape`, an index signature), where the aggregate is stored
 * JSON the platform hands back verbatim.
 */
export type CollectorAggregate<TFields extends AggregatedResultShape> =
  string extends keyof TFields
    ? Record<string, unknown>
    : InferAggregatedResult<TFields>;

/**
 * Result from a collector execution.
 */
export interface CollectorResult<TResult> {
  /** Collector-specific result data */
  result: TResult;
  /** Optional error message if collection partially failed */
  error?: string;
}

/**
 * Curated, read-only metadata about the health check + system a collector
 * run is for. Metadata only - never secrets/config.
 */
export interface CollectorRunContext {
  check: { id: string; name: string; intervalSeconds: number };
  /**
   * The monitored system. `metadata` is the system's free-form catalog custom
   * fields (verbatim values) - metadata only, never secrets. Exposed to
   * templating as `{{ system.metadata.<key> }}` (namespaced under `.metadata`
   * so a custom field can never shadow the structural `id`/`name`). Optional
   * for version-skew / test-fixture safety; treat an absent value as `{}`.
   */
  system: { id: string; name: string; metadata?: Record<string, unknown> };
  /**
   * The resolved environment for THIS run, when the check fanned out into
   * one. Absent when the assignment opts out or the system has no
   * environments (the env-less run). `fields` is the environment's
   * free-form custom metadata (verbatim values) - metadata only, never
   * secrets. Exposed to scripts as `globalThis.context.environment` (inline)
   * and the `CHECKSTACK_ENV_*` shell vars.
   */
  environment?: { id: string; name: string; fields: Record<string, unknown> };
}

/**
 * A semantic config problem found by {@link CollectorStrategy.validateConfig}.
 * `path` is relative to the collector's own config (e.g. `["numeratorField"]`).
 */
export interface CollectorConfigIssue {
  path: Array<string | number>;
  message: string;
}

/**
 * Generic collector strategy interface.
 *
 * Collectors extend health check strategies by providing additional metrics
 * collection capabilities. They receive a connected transport client and
 * produce typed results with chart metadata.
 *
 * The generics tie every part of a collector together, so a mismatch is a
 * compile error: `execute` returns `TResult` (the `result` schema's type),
 * `mergeResult` folds `TResult` runs into the aggregate inferred from
 * `aggregatedResult`'s fields, and `supportedPlugins` only accepts strategy
 * plugins whose transport client is a `TClient`.
 *
 * @template TClient - Transport client type (e.g., SshTransportClient)
 * @template TConfig - Collector configuration schema
 * @template TResult - Per-execution result type
 * @template TAggregatedFields - Aggregated field definitions of `aggregatedResult`
 */
export interface CollectorStrategy<
  TClient extends TransportClient<unknown, unknown>,
  TConfig = unknown,
  TResult = Record<string, unknown>,
  TAggregatedFields extends AggregatedResultShape = AggregatedResultShape,
> extends RegistryDefinition<TConfig> {
  /**
   * The transport strategy plugins this collector runs inside, as
   * {@link TransportPluginRef}s (`defineTransportPlugin`). Typed by the
   * strategy's transport client, so listing a strategy whose client is not a
   * `TClient` does not compile. The registry matches collectors to strategies
   * by `pluginId`.
   */
  supportedPlugins: ReadonlyArray<TransportPluginRef<TClient>>;

  /**
   * Whether multiple instances of this collector can be added to one config.
   * Default: false (one instance per collector type)
   */
  allowMultiple?: boolean;

  /** Per-execution result schema (with x-chart-* metadata) */
  result: Versioned<TResult>;

  /**
   * What the result looks like to a user: the fields rules may read (labels,
   * units, kinds), the default rules a new check starts with, how the result
   * is captured for the runs viewer, and optionally which result viewer
   * renders it. Declared with `defineCollectorResult` from the SAME schema as
   * `result`, so a path that is not a result field does not compile.
   */
  resultContract: CollectorResultContract<TResult>;

  /** Aggregated result schema for bucket storage with merge function */
  aggregatedResult: VersionedAggregated<TAggregatedFields>;

  /**
   * Execute the collector using the provided transport client.
   *
   * @param params.config - Validated collector configuration
   * @param params.client - Connected transport client
   * @param params.pluginId - ID of the transport strategy invoking this collector
   * @param params.runContext - Curated, read-only metadata about the health
   *   check + system this run is for (metadata only, never secrets/config)
   * @returns Collector result with typed metadata
   */
  execute(params: {
    config: TConfig;
    client: TClient;
    pluginId: string;
    runContext?: CollectorRunContext;
    /**
     * Resolved secret env for THIS run (the collector's declared
     * `secretEnv` mapped to values), delivered just-in-time. Injected into
     * the collector's script execution env and never persisted. Empty /
     * absent when the collector declares no secrets. The collector is
     * responsible for masking these values out of its returned output
     * (source-side defense in depth).
     */
    secretEnv?: Record<string, string>;
    /**
     * Optional abort signal, aborted when the run's hard timeout fires. A
     * collector that starts long-running work (a spawned process, a request)
     * may honour it to stop early. Absent when the caller sets no timeout.
     */
    signal?: AbortSignal;
  }): Promise<CollectorResult<TResult>>;

  /**
   * Optional SEMANTIC validation that a zod schema cannot express because it
   * needs live data (e.g. "this metric is a gauge, so `increase` is always 0").
   * Called by the health-check `validateConfiguration` path (and so by the AI
   * `propose` dry run) AFTER the config passed its strict schema parse.
   *
   * Return every issue at once; an empty array means valid. The strategy
   * config is passed raw (it may itself be invalid), so read it defensively.
   * A THROW (e.g. the lookup's database is unreachable) is not a verdict on the
   * config: the caller ignores it rather than rejecting a possibly valid draft.
   */
  validateConfig?(params: {
    config: TConfig;
    strategyConfig: Record<string, unknown>;
  }): Promise<CollectorConfigIssue[]>;

  /**
   * Optional DUPLICATE guard for collectors whose configuration identifies one
   * watched thing (e.g. "alert on this log pattern"). Returns an issue when an
   * equivalent health check already exists, `undefined` when it does not.
   *
   * Unlike `validateConfig`, a duplicate is enforced on the server: it is
   * reported by `validateConfiguration` (so the editor and the AI propose dry
   * run show it) AND rejects `createConfiguration` / `createAndAssign` with a
   * CONFLICT. `existingConfigurationId` is set when validating an edit, so a
   * check never collides with itself. A THROW is not a verdict (the lookup
   * failed): the caller treats it as "no duplicate".
   */
  checkDuplicate?(params: {
    config: TConfig;
    strategyConfig: Record<string, unknown>;
    existingConfigurationId?: string;
  }): Promise<CollectorConfigIssue | undefined>;

  /**
   * The identity `checkDuplicate` guards (e.g. stream + pattern), or
   * `undefined` when the config has none. A collector that implements
   * `checkDuplicate` SHOULD implement this too: create and update take a
   * database advisory lock per key around "check, then write", so two
   * concurrent requests for the same thing cannot both pass the check.
   */
  duplicateKey?(params: {
    config: TConfig;
    strategyConfig: Record<string, unknown>;
  }): string | undefined;

  /**
   * Incrementally merge new run data into an existing aggregate.
   * Called after each health check run for real-time aggregation.
   *
   * @param existing - Existing aggregated result (undefined for first run in bucket)
   * @param newRun - Data from the new run to merge
   * @returns Updated aggregated result
   */
  mergeResult(
    existing: CollectorAggregate<TAggregatedFields> | undefined,
    newRun: HealthCheckRunForAggregation<TResult>,
  ): CollectorAggregate<TAggregatedFields>;
}
