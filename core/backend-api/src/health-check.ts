import type {
  LucideIconName,
  RegistryDefinition,
  Text,
  TransportPluginRef,
} from "@checkstack/common";
import { Versioned } from "./config-versioning";
import { createExtensionPoint } from "./extension-point";
import type { TransportClient } from "./transport-client";
import type {
  VersionedAggregated,
  AggregatedResultShape,
  InferAggregatedResult,
} from "./aggregated-result";
import type { BaseStrategyConfig } from "./base-strategy-config";

/**
 * Health check result with typed metadata.
 * TMetadata is defined by each strategy's resultMetadata schema.
 */
export interface HealthCheckResult<TMetadata = Record<string, unknown>> {
  status: "healthy" | "unhealthy" | "degraded";
  latencyMs?: number;
  message?: string;
  metadata?: TMetadata;
}

/**
 * Raw run data for aggregation (passed to mergeResult function).
 */
export interface HealthCheckRunForAggregation<
  TResultMetadata = Record<string, unknown>,
> {
  status: "healthy" | "unhealthy" | "degraded";
  latencyMs?: number;
  metadata?: TResultMetadata;
}

/**
 * Optional, structured transport timing breakdown a strategy can surface to
 * the executor. Mirrors `RunTimings` in `@checkstack/healthcheck-common` (the
 * canonical zod schema) but is declared here so `backend-api` stays free of a
 * dependency on the healthcheck domain package. Every field is OPTIONAL and in
 * milliseconds; a strategy populates only the phases it can measure.
 *
 * - `dnsMs`: DNS resolution.
 * - `connectMs`: TCP connect (after DNS).
 * - `tlsMs`: TLS handshake (https / secured transports only).
 * - `waitMs`: server processing / time-to-first-byte.
 * - `transferMs`: response body transfer.
 * - `processingMs`: operation time for non-HTTP transports (DB query, command
 *   exec, RPC) where the finer network phases do not apply.
 */
export interface TransportTimings {
  dnsMs?: number;
  connectMs?: number;
  tlsMs?: number;
  waitMs?: number;
  transferMs?: number;
  processingMs?: number;
}

/**
 * Connected transport client with cleanup capability.
 */
export interface ConnectedClient<
  TClient extends TransportClient<never, unknown>,
> {
  /** The connected transport client */
  client: TClient;
  /** Close the connection and release resources */
  close(): void;
  /**
   * Optional, MUTABLE transport timing breakdown for this run. The executor
   * reads it AFTER collectors finish and lifts it into the run's
   * `metadata.timings`. Strategies whose connect/handshake phases are measured
   * in `createClient` populate this once up front; strategies whose phases are
   * measured per-request (e.g. HTTP) mutate it from inside `exec` so the
   * executor observes the last request's phases. Absent for strategies that
   * cannot measure sub-phases - the executor then falls back to the coarse
   * `connectionTimeMs` + processing split.
   */
  timings?: TransportTimings;
}

/** Optional per-run options the executor passes to `createClient`. */
export interface HealthCheckClientOptions {
  /** Aborted when the run's hard timeout fires. */
  signal?: AbortSignal;
}

/**
 * Health check strategy definition with typed config and transport client.
 *
 * Strategies provide a `createClient` function that establishes a connection
 * and returns a transport client. The platform executor handles running
 * collectors and basic health check logic (connectivity test, latency measurement).
 *
 * @template TConfig - Configuration type for this strategy (must include timeout)
 * @template TClient - Transport client type (e.g., SshTransportClient)
 * @template TResult - Per-run result type (for aggregation)
 * @template TAggregatedFields - Aggregated field definitions for VersionedAggregated
 */
export interface HealthCheckStrategy<
  TConfig extends BaseStrategyConfig = BaseStrategyConfig,
  TClient extends TransportClient<never, unknown> = TransportClient<
    never,
    unknown
  >,
  TResult = unknown,
  TAggregatedFields extends AggregatedResultShape = AggregatedResultShape,
> extends RegistryDefinition<TConfig> {
  /** Strategy category for UI grouping in the strategy picker */
  category?: string;
  /**
   * Optional operator setup guide, in Markdown. Rendered as a collapsible
   * "Setup guide" callout above the strategy config fields in the health-check
   * editor. Use it for strategies that need host-side setup before the check
   * can run (e.g. a container runtime that requires a read-only socket-proxy).
   * Keep it concise and link to the full docs page for depth.
   */
  setupInstructions?: string;

  /**
   * Starting points the health-check editor offers as "What to check" type
   * chips (and under "More types"): a label plus the check items (collectors)
   * a new check of this strategy starts with. Declared here, served by
   * `getStrategies`, never hard-coded in a frontend.
   */
  templates?: ReadonlyArray<StrategyTemplate>;

  /** Optional result schema with versioning and migrations */
  result?: Versioned<TResult>;

  /** Aggregated result schema for long-term bucket storage with automatic merging */
  aggregatedResult: VersionedAggregated<TAggregatedFields>;

  /**
   * Create a connected transport client from the configuration.
   * The platform will use this client to execute collectors.
   *
   * Implement strategies by extending {@link HealthCheckStrategyBase}: its
   * `createClient` validates the raw config against `config` and hands the
   * typed value to your `connect`, so no strategy can forget the validation.
   *
   * @param config - Strategy configuration as stored (validated by the base)
   * @param options.signal - Optional abort signal. The executor aborts it when
   *   the run's hard timeout fires, so a strategy that honours it can tear its
   *   connection down early. Optional: strategies may ignore it (the executor
   *   still closes a client that is built after the timeout).
   * @returns Connected client wrapper with close() method
   * @throws Error if connection fails (will be caught by executor)
   */
  createClient(
    config: unknown,
    options?: HealthCheckClientOptions,
  ): Promise<ConnectedClient<TClient>>;

  /**
   * Incrementally merge new run data into an existing aggregate.
   * Called after each health check run for real-time aggregation.
   * Core metrics (counts, latency) are auto-calculated by platform.
   * This function only handles strategy-specific result aggregation.
   *
   * @param existing - Existing aggregated result (undefined for first run in bucket)
   * @param newRun - Data from the new run to merge
   * @returns Updated aggregated result
   */
  mergeResult(
    existing: Record<string, unknown> | undefined,
    newRun: HealthCheckRunForAggregation<TResult>,
  ): Record<string, unknown>;
}

/**
 * A starting point a strategy offers in the health-check editor (see
 * {@link HealthCheckStrategy.templates}).
 */
export interface StrategyTemplate {
  /** Unique within the strategy, e.g. `"website"`. */
  id: string;
  /** Sentence case, e.g. "Website or API". */
  label: Text;
  description?: Text;
  icon?: LucideIconName;
  /**
   * Position among the editor's featured type chips (lower first, unique
   * across every strategy). Absent: the template is listed only under "More
   * types".
   */
  featured?: number;
  /** Starting strategy config, merged over the config schema's defaults. */
  config?: Record<string, unknown>;
  /**
   * The check items the template starts with. `collectorId` is FULLY
   * QUALIFIED (`<plugin>.<collector>`, e.g. `healthcheck-http.request`) and
   * must be a collector registered for this strategy.
   */
  collectors: ReadonlyArray<{
    collectorId: string;
    config?: Record<string, unknown>;
  }>;
}

/**
 * A registered strategy with its owning plugin metadata and qualified ID.
 */
export interface RegisteredStrategy {
  strategy: HealthCheckStrategy;
  ownerPluginId: string;
  qualifiedId: string;
}

/**
 * Read side of the registered health-check strategies. Contribute a strategy
 * with {@link healthCheckStrategyExtensionPoint}, never through this service.
 */
export interface HealthCheckRegistry {
  getStrategy(id: string): HealthCheckStrategy | undefined;
  getStrategies(): HealthCheckStrategy[];
  /**
   * Get all registered strategies with their metadata (qualified ID, owner plugin).
   */
  getStrategiesWithMeta(): RegisteredStrategy[];
}

/**
 * Contribute a health-check strategy: `register(strategy)`. Its qualified id is
 * `<contributing plugin id>.<strategy id>` and is stored in every health check
 * of that kind, so a registered id never changes.
 */
export interface HealthCheckStrategyExtensionPoint {
  register<S extends HealthCheckStrategy>(strategy: S): void;
}

/**
 * Register a health-check strategy, a kind of check (HTTP, TCP, SQL, ...)
 * with its config schema and transport.
 */
export const healthCheckStrategyExtensionPoint =
  createExtensionPoint<HealthCheckStrategyExtensionPoint>(
    "healthcheck.strategy",
  );

/**
 * Base class every health-check strategy extends (template method).
 *
 * The registry and the executor only know the erased strategy, so
 * `createClient` necessarily receives the config as `unknown`. This base owns
 * that boundary ONCE: `createClient` validates the raw value with the
 * strategy's own `config` (`Versioned.validate`) and passes the typed result to
 * the subclass's {@link HealthCheckStrategyBase.connect}. A strategy therefore
 * never sees an unvalidated config and never repeats `this.config.validate`.
 *
 * `transport` is the strategy plugin's {@link TransportPluginRef}, typed by
 * `TClient`; collectors list the same ref in `supportedPlugins`, which is how
 * the compiler checks a collector accepts this strategy's client.
 *
 * ```ts
 * export class MyStrategy extends HealthCheckStrategyBase<MyConfig, MyClient, MyResult, typeof myAggregatedFields> {
 *   id = "my";
 *   label = "My check";
 *   transport = myTransportPlugin;
 *   config = new Versioned({ version: 1, schema: myConfigSchema });
 *   aggregatedResult = new VersionedAggregated({ version: 1, fields: myAggregatedFields });
 *   protected async connect(config: MyConfig) {
 *     const connection = await open(config.host);
 *     return { client: wrap(connection), close: () => connection.end() };
 *   }
 *   mergeResult(existing, run) { ... }
 * }
 * ```
 */
export abstract class HealthCheckStrategyBase<
  TConfig extends BaseStrategyConfig,
  TClient extends TransportClient<never, unknown>,
  TResult = unknown,
  TAggregatedFields extends AggregatedResultShape = AggregatedResultShape,
> implements HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields>
{
  abstract id: string;
  abstract label: Text;
  // `declare`: typed for subclasses, never emitted, so the base defines no own
  // `undefined` properties that would shadow nothing but still show up on the
  // instance.
  declare description?: Text;
  declare icon?: LucideIconName;
  declare category?: string;
  declare setupInstructions?: string;
  declare templates?: ReadonlyArray<StrategyTemplate>;
  abstract config: Versioned<TConfig>;
  declare result?: Versioned<TResult>;
  abstract aggregatedResult: VersionedAggregated<TAggregatedFields>;
  /** The strategy plugin's transport ref (see {@link TransportPluginRef}). */
  abstract transport: TransportPluginRef<TClient>;

  /**
   * Validate the stored (already migrated and rendered) config against
   * `config`, then connect. Do not override: implement {@link connect}. An
   * invalid config rejects the returned promise.
   */
  async createClient(
    config: unknown,
    options?: HealthCheckClientOptions,
  ): Promise<ConnectedClient<TClient>> {
    return this.connect(this.config.validate(config), options);
  }

  /** Establish the connection from a VALIDATED config. */
  protected abstract connect(
    config: TConfig,
    options?: HealthCheckClientOptions,
  ): Promise<ConnectedClient<TClient>>;

  /** Fold one run into the aggregate inferred from `aggregatedResult`. */
  abstract mergeResult(
    existing: InferAggregatedResult<TAggregatedFields> | undefined,
    newRun: HealthCheckRunForAggregation<TResult>,
  ): InferAggregatedResult<TAggregatedFields>;
}
