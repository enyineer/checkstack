import { pluginMetadata } from "@checkstack/healthcheck-common";
import type {
  AssertionSetInput,
  PluginIcon,
  RegistryCapabilities,
  RegistryDefinition,
  StoredText,
  Text,
  TransportClient,
  TransportPluginRef,
} from "@checkstack/common";
import {
  createExtensionPoint,
  createServiceRef,
} from "@checkstack/backend-api";
import { type Versioned } from "@checkstack/common";
import type {
  VersionedAggregated,
  AggregatedResultShape,
  InferAggregatedResult,
} from "./aggregated-result";
import type {
  StateThresholds,
  StrategyCategory,
  StrategyCategoryId,
} from "@checkstack/healthcheck-common";
import type { BaseStrategyConfig } from "./base-strategy-config";
import type { CollectorRegistry } from "./collector-registry";
import type { HealthCheckExecution, PushRunRecorder } from "./push-execution";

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
 * canonical zod schema). Every field is OPTIONAL and in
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
  /**
   * Close the connection and release resources. Async: real transports (a
   * pg pool, an ssh session, a gRPC channel) tear down asynchronously, and the
   * executor awaits it inside a bounded teardown window so a hung close never
   * stalls the run.
   */
  close(): Promise<void>;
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
  /**
   * What the strategy's OWN settings find wrong with a connection that was
   * established (a certificate closer to its end than the check allows), as one
   * sentence. It makes a check WITHOUT check items unhealthy; with items the
   * matching item reports it as a rule. Never a transport failure: throw for
   * those.
   */
  connectionProblem?: string;
}

/**
 * What the executor hands `createClient`: the stored (rendered) config as an
 * unvalidated value and the per-run context. One typed object, so a new piece
 * of run context can be added later without breaking any strategy.
 */
export interface HealthCheckCreateClientParams {
  /** The strategy config as stored (validated by the strategy base class). */
  config: unknown;
  /** Aborted when the run's hard timeout fires. */
  signal?: AbortSignal;
}

/**
 * What {@link HealthCheckStrategyBase.connect} receives: the VALIDATED config
 * and the per-run context.
 */
export interface HealthCheckConnectParams<TConfig> {
  config: TConfig;
  /** Aborted when the run's hard timeout fires. */
  signal?: AbortSignal;
}

/** `host:port`, or the host and port of a `url`; `undefined` for a value that is still a template. */
function connectionTarget(config: Record<string, unknown>): string | undefined {
  const text = (key: string): string | undefined => {
    const value = config[key];
    const shown = typeof value === "number" ? String(value) : value;
    return typeof shown === "string" && shown.trim() && !shown.includes("{{") ? shown.trim() : undefined;
  };
  const host = text("host");
  if (host) {
    const port = text("port");
    return port ? `${host.includes(":") ? `[${host}]` : host}:${port}` : host;
  }
  const url = text("url") ?? text("baseUrl") ?? text("endpoint");
  if (!url) return undefined;
  try {
    return new URL(url).host || undefined;
  } catch {
    return undefined;
  }
}

/**
 * The aggregation input of `mergeResult`: the aggregate so far and the new run.
 */
export interface HealthCheckMergeResultParams<TExisting, TRun> {
  /** Existing aggregate (undefined for the first run in a bucket). */
  existing: TExisting | undefined;
  /** Data from the run to fold in. */
  run: HealthCheckRunForAggregation<TRun>;
}

/**
 * Capability flags a strategy declares about itself (read from
 * `RegistryDefinition.capabilities`). The platform decides behavior from a
 * declared flag, never from the strategy's id.
 */
export type HealthCheckStrategyCapabilities = RegistryCapabilities & {
  /** Runs on a satellite agent. Absent means `true`. */
  satellite?: boolean;
  /** Probes outward over the network from the runner (egress policy applies). Absent means `true`. */
  egress?: boolean;
  /**
   * Every run is expensive (a browser: hundreds of MB, several cores). The
   * executor admits each run of such a strategy through a single-flight lane of
   * its own, so one slice never stacks runs and a pod runs at most the lane's
   * capacity at once; the others wait their turn. Absent means `false`.
   */
  heavy?: boolean;
  /**
   * How many runs of a heavy strategy this process can do at once, when it has
   * a limit of its own. The lane never lets more in than that, so no run uses up
   * its timeout waiting for the strategy.
   */
  maxConcurrent?: number;
  /**
   * How runs come into being (see {@link HealthCheckExecution}). Absent means
   * `"pull"`; a `"push"` strategy is skipped by the executor, the schedule
   * reconciler, adaptive timeouts, the slow-check classifier and satellite
   * assignment.
   */
  execution?: HealthCheckExecution;
};

/**
 * Whether the node running the strategy can run it right now. A strategy that
 * needs something the node may lack (a browser binary, kernel namespaces)
 * answers here, so the platform says "unavailable, and why" instead of failing
 * runs one by one without a word.
 */
export type StrategyReadiness =
  | { ready: true }
  | {
      ready: false;
      /** The thing it needs is not there, or is there but cannot run safely. */
      code: "missing" | "unsafe";
      /**
       * What it needs, as a noun without an article: "browser". Screens build
       * the sentence from it and the name of the location ("EU West has no
       * browser installed.").
       */
      needs: string;
      /** For logs and the failed run, seen from the node itself: "No browser is installed here." */
      reason: string;
    };

/**
 * A link a strategy or collector adds to the problem story of a failing check:
 * "where to look next". Same shape as the platform's story links (resolved to
 * a current name and page by the owning plugin's frontend), narrowed to the two
 * roles a contribution may use. The check's own links ("Open check", the run)
 * are the platform's; a contribution never replaces them.
 */
export interface HealthStoryLink {
  /** The story-link namespace of the plugin that resolves it ("metricstream"). */
  namespace: string;
  /** What the link points at within that namespace ("stream"). */
  kindId: string;
  /** The qualified resource type, so the viewer's read access gates the link. */
  resourceType: string;
  resourceId: string;
  /** Short action label: "Open stream". */
  label: StoredText;
  /**
   * `primary` is the ONE next step the problem page offers first; when a
   * contribution gives one, the platform demotes "Open check" to related.
   * `related` links are listed under "Related".
   */
  role: "primary" | "related";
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
> extends RegistryDefinition<TConfig, HealthCheckStrategyCapabilities> {
  /**
   * REQUIRED grouping id for the strategy picker: one of the platform's
   * `StrategyCategory` ids, or `<pluginId>.<id>` for a group of your own.
   */
  category: StrategyCategoryId;
  /** The name of your own group; required with one, ignored otherwise. */
  categoryLabel?: Text;
  /**
   * REQUIRED: does connecting already test something? `true` when a run
   * without any check item is a useful check because `connect` reaches the
   * target (a TCP port, a TLS handshake, a database login). `false` when
   * `connect` makes no request (a DNS lookup or an HTTP request happens in the
   * check item): such a check would always be healthy, so the editor asks for a
   * check item before it saves a new one. Stored checks keep running.
   */
  connectionIsTheCheck: boolean;
  /**
   * REQUIRED: one thing a check of this kind looks at, as words that fit after
   * "for example": lower case, with its article, no full stop ("a DNS record",
   * "a command to run"). The editor shows it where a check has no check item.
   */
  example: Text;
  /**
   * Optional operator setup guide, in Markdown. Rendered as a collapsible
   * "Setup guide" callout above the strategy config fields in the health-check
   * editor. Use it for strategies that need host-side setup before the check
   * can run (e.g. a container runtime that requires a read-only socket-proxy).
   * Keep it concise and link to the full docs page for depth.
   */
  setupInstructions?: Text;

  /**
   * Links to add to the problem story of a failing check of this strategy, from
   * its stored config (read it defensively: it may be of an older shape). A
   * stream strategy returns "Open stream" as primary, so the problem page leads
   * with the thing to look at rather than the check's settings. Pure and cheap.
   */
  storyLinks?(params: { config: Record<string, unknown> }): HealthStoryLink[];

  /**
   * Where a check with this config connects to, for the sentence of a run that
   * could not complete ("Could not connect to orders-db:5432: connection
   * refused"). {@link HealthCheckStrategyBase} answers for a config with a
   * `host` (and `port`) or a `url`, `baseUrl` or `endpoint`; override it when your fields are called
   * something else. Never include credentials.
   */
  describeTarget?(params: { config: Record<string, unknown> }): string | undefined;

  /**
   * Starting points the health-check editor offers as "What to check" type
   * chips (and under "More types"): a label plus the check items (collectors)
   * a new check of this strategy starts with. Declared here, served by
   * `getStrategies`, never hard-coded in a frontend.
   */
  templates?: ReadonlyArray<StrategyTemplate>;

  /**
   * Optional: can THIS node run the strategy? Absent means always ready. Cheap
   * and side-effect free (it is read for every strategy listing). A run on a
   * node that is not ready must still fail with the same reason.
   */
  readiness?(): StrategyReadiness | Promise<StrategyReadiness>;

  /** Optional result schema with versioning and migrations */
  result?: Versioned<TResult>;

  /**
   * PUSH strategies only (`capabilities.execution === "push"`): expose ONE
   * received observation (a ping the monitored job sent) as the transport
   * client the strategy's collectors read from. The platform calls it instead
   * of `createClient`, so collector execution, templating and rule evaluation
   * are the SAME code path a pulled run takes. `observation` is whatever the
   * owning plugin stored for the ping; the strategy narrows it.
   */
  createObservationClient?(observation: unknown): ConnectedClient<TClient>;

  /**
   * PUSH strategies only: the expected gap between two calls, in seconds, read
   * from the stored config (`undefined` when it cannot be told). The platform
   * stores it as the check's `intervalSeconds`, so what the interval drives
   * (recovery time, staleness) means something for a check with no timer.
   */
  expectedIntervalSeconds?(config: unknown): number | undefined;

  /**
   * When a check of this type counts as degraded or unhealthy while its
   * assignment sets no thresholds. Absent means the platform default (degraded
   * after 2 failed runs in a row, unhealthy after 5), which suits a probe that
   * runs every few minutes. Declare it when one failed run already matters.
   */
  defaultStateThresholds?: StateThresholds;

  /**
   * PUSH strategies only: the latest observation stored for a slice ("Test
   * now" reads it instead of probing). `undefined` when no ping arrived yet.
   */
  loadLastObservation?(args: {
    configurationId: string;
    systemId: string;
    environmentId: string | null;
  }): Promise<{ observation: unknown; receivedAt: Date } | undefined>;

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
   * @param params.config - Strategy configuration as stored (validated by the base)
   * @param params.signal - Optional abort signal. The executor aborts it when
   *   the run's hard timeout fires, so a strategy that honors it can tear its
   *   connection down early. Optional: strategies may ignore it (the executor
   *   still closes a client that is built after the timeout).
   * @returns Connected client wrapper with close() method
   * @throws Error if connection fails (will be caught by executor)
   */
  createClient(
    params: HealthCheckCreateClientParams,
  ): Promise<ConnectedClient<TClient>>;

  /**
   * Incrementally merge new run data into an existing aggregate.
   * Called after each health check run for real-time aggregation.
   * Core metrics (counts, latency) are auto-calculated by platform.
   * This function only handles strategy-specific result aggregation.
   *
   * @param params.existing - Existing aggregated result (undefined for first run in bucket)
   * @param params.run - Data from the new run to merge
   * @returns Updated aggregated result
   */
  mergeResult(
    params: HealthCheckMergeResultParams<
      InferAggregatedResult<TAggregatedFields>,
      TResult
    >,
  ): InferAggregatedResult<TAggregatedFields>;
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
  icon?: PluginIcon;
  /**
   * The platform group the template is listed under, when it is not the
   * strategy's own: a RabbitMQ template of the HTTP strategy belongs to
   * messaging.
   */
  category?: StrategyCategory;
  /**
   * Position among the editor's featured type chips (lower first, unique
   * across every strategy). Absent: the template is listed only under "More
   * types".
   */
  featuredOrder?: number;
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
    /**
     * The rules the check item starts with, instead of the collector's
     * default rules. Same shape the editor stores (rules and groups).
     */
    assertions?: AssertionSetInput;
  }>;
}

/**
 * Contribute ready-made templates to ANOTHER plugin's strategy: presets such as
 * "Elasticsearch cluster health" that are an HTTP check with a URL path and
 * rules already filled in. The contributing plugin depends on the health-check
 * platform only; it names the target strategy by its qualified id
 * (`<plugin>.<strategy>`) and never imports the strategy's package.
 */
export interface HealthCheckTemplateExtensionPoint {
  /**
   * Offer `templates` for the strategy `strategyId`. Template ids must be
   * unique within that strategy (a clash with the strategy's own template wins
   * for the strategy).
   */
  register(args: {
    strategyId: string;
    templates: ReadonlyArray<StrategyTemplate>;
  }): void;
}

/**
 * Add templates to a health-check strategy another plugin owns. A template is a
 * preset: a filled-in config plus starting rules, offered when somebody creates
 * a check ("Elasticsearch cluster health" for the HTTP strategy).
 */
export const healthCheckTemplateExtensionPoint =
  createExtensionPoint<HealthCheckTemplateExtensionPoint>({
    plugin: pluginMetadata,
    id: "template",
    contributions: { register: "call" },
    description:
      "Contribute ready-made templates (a preset config plus starting rules) to a health-check strategy owned by another plugin.",
    since: "1.0.0",
  });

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
  /**
   * Contribute a strategy. It leaves when the plugin is uninstalled; stored
   * checks of that kind then report a missing strategy until it is back.
   */
  register<
    TConfig extends BaseStrategyConfig,
    TClient extends TransportClient<never, unknown>,
    TResult,
    TAggregatedFields extends AggregatedResultShape,
  >(
    strategy: HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields>,
  ): void;
}

/**
 * Register a health-check strategy, a kind of check (HTTP, TCP, SQL, ...)
 * with its config schema and transport.
 */
export const healthCheckStrategyExtensionPoint =
  createExtensionPoint<HealthCheckStrategyExtensionPoint>({
    plugin: pluginMetadata,
    id: "strategy",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
    description:
      "Contribute a kind of health check (HTTP, TCP, SQL, ...): its config schema, transport client and result aggregation.",
    since: "1.0.0",
  });

/**
 * The read side of the registered strategies and collectors, provided by the
 * health-check plugin. Depend on these refs (never on the host) to look a
 * strategy or collector up by its qualified id.
 */
export const healthcheckServices = {
  healthCheckRegistry: createServiceRef<HealthCheckRegistry>({ plugin: pluginMetadata, id: "healthCheckRegistry" }),
  collectorRegistry: createServiceRef<CollectorRegistry>({ plugin: pluginMetadata, id: "collectorRegistry" }),
  /** Records runs for `execution: "push"` strategies (see {@link PushRunRecorder}). */
  pushRunRecorder: createServiceRef<PushRunRecorder>({ plugin: pluginMetadata, id: "pushRunRecorder" }),
};

/**
 * Base class every health-check strategy extends (template method).
 *
 * The registry and the executor only know the erased strategy, so
 * `createClient` necessarily receives the config as `unknown`. This base owns
 * that boundary ONCE: `createClient` validates the raw value with the
 * strategy's own `config` (`Versioned.validateStored`) and passes the typed result to
 * the subclass's {@link HealthCheckStrategyBase.connect}. A strategy therefore
 * never sees an unvalidated config and never repeats `this.config.validate`.
 *
 * `transport` is the strategy plugin's {@link TransportPluginRef}, typed by
 * `TClient`; collectors list the same ref in `supportedPlugins`, which is how
 * the compiler checks a collector accepts this strategy's client.
 *
 * ```ts
 * const configSchema = baseStrategyConfigSchema.extend({
 *   host: z.string().max(253).describe("Host name"),
 * });
 * const aggregatedFields = {
 *   successRate: aggregatedRate({ "x-chart-type": "gauge", "x-anomaly-enabled": false }),
 * };
 * type MyConfig = z.infer<typeof configSchema>;
 * type MyClient = TransportClient<string, string>;
 * type MyResult = { ok: boolean };
 *
 * export class MyStrategy extends HealthCheckStrategyBase<MyConfig, MyClient, MyResult, typeof aggregatedFields> {
 *   id = "my";
 *   label = "My check";
 *   category = StrategyCategory.NETWORKING;
 *   connectionIsTheCheck = false; // `connect` makes no request
 *   example = "a page to load";
 *   transport = defineTransportPlugin<MyClient>({ pluginMetadata });
 *   config = new Versioned({ version: 1, schema: configSchema });
 *   aggregatedResult = new VersionedAggregated({ version: 1, fields: aggregatedFields });
 *
 *   protected async connect({ config }: HealthCheckConnectParams<MyConfig>) {
 *     const client: MyClient = { exec: async (path) => (await fetch(`https://${config.host}/${path}`)).text() };
 *     return { client, close: async () => {} };
 *   }
 *
 *   mergeResult({ existing, run }: Parameters<HealthCheckStrategyBase<MyConfig, MyClient, MyResult, typeof aggregatedFields>["mergeResult"]>[0]) {
 *     return { successRate: mergeRate({ existing: existing?.successRate, success: run.metadata?.ok }) };
 *   }
 * }
 * ```
 */
export abstract class HealthCheckStrategyBase<
  TConfig extends BaseStrategyConfig,
  TClient extends TransportClient<never, unknown>,
  TResult = unknown,
  TAggregatedFields extends AggregatedResultShape = AggregatedResultShape,
> implements HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields> {
  abstract id: string;
  abstract label: Text;
  /** REQUIRED: the strategy picker group (see {@link HealthCheckStrategy.category}). */
  abstract category: StrategyCategoryId;
  /** REQUIRED (see {@link HealthCheckStrategy.connectionIsTheCheck}). */
  abstract connectionIsTheCheck: boolean;
  /** REQUIRED (see {@link HealthCheckStrategy.example}). */
  abstract example: Text;
  categoryLabel?: Text;
  // `declare`: typed for subclasses, never emitted, so the base defines no own
  // `undefined` properties that would shadow nothing but still show up on the
  // instance.
  declare description?: Text;
  declare icon?: PluginIcon;
  declare setupInstructions?: Text;
  declare templates?: ReadonlyArray<StrategyTemplate>;
  declare createObservationClient?: (
    observation: unknown,
  ) => ConnectedClient<TClient>;
  declare expectedIntervalSeconds?: (config: unknown) => number | undefined;
  declare loadLastObservation?: HealthCheckStrategy<
    TConfig,
    TClient,
    TResult,
    TAggregatedFields
  >["loadLastObservation"];
  abstract config: Versioned<TConfig>;
  declare result?: Versioned<TResult>;
  abstract aggregatedResult: VersionedAggregated<TAggregatedFields>;
  /** The strategy plugin's transport ref (see {@link TransportPluginRef}). */
  abstract transport: TransportPluginRef<TClient>;

  /**
   * Validate the stored (already migrated and rendered) config against
   * `config`, then connect. Do not override: implement {@link connect}. An
   * invalid config rejects the returned promise. A config saved before a limit
   * was tightened still connects with its stored values (`validateStored`):
   * limits are enforced when a config is saved, never by failing a check.
   */
  async createClient({
    config,
    signal,
  }: HealthCheckCreateClientParams): Promise<ConnectedClient<TClient>> {
    return this.connect({ config: this.config.validateStored({ data: config }), signal });
  }

  /** See {@link HealthCheckStrategy.describeTarget}. */
  describeTarget({ config }: { config: Record<string, unknown> }): string | undefined {
    return connectionTarget(config);
  }

  /** Establish the connection from a VALIDATED config. */
  protected abstract connect(
    params: HealthCheckConnectParams<TConfig>,
  ): Promise<ConnectedClient<TClient>>;

  /** Fold one run into the aggregate inferred from `aggregatedResult`. */
  abstract mergeResult(
    params: HealthCheckMergeResultParams<
      InferAggregatedResult<TAggregatedFields>,
      TResult
    >,
  ): InferAggregatedResult<TAggregatedFields>;
}
