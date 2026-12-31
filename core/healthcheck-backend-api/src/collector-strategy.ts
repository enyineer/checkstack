import type {
  CollectorResultContract,
  RegistryDefinition,
  RuleState,
  TransportClient,
  TransportPluginRef,
  TransportStageId,
  Text,
  Versioned,
} from "@checkstack/common";
import type { ResultFieldWords } from "@checkstack/healthcheck-common";
import type { HealthCheckMergeResultParams, HealthStoryLink } from "./health-check";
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

/** A run's result in words, as {@link CollectorStrategy.describeResult} gives it. */
export interface CollectorResultWords {
  /** One entry per asked field the collector can name better than its contract. */
  fields?: ReadonlyArray<ResultFieldWords>;
  /** The error without keys, and the part of the item it happened in. */
  error?: { part?: string; text: string };
}

/** Why a probe could not complete (open: a collector may name its own kind). */
export type CollectorFailureKind =
  | "timeout"
  | "refused"
  | "unreachable"
  | "tls"
  | "protocol"
  | "config"
  | "spawn"
  | "aborted"
  | (string & {});

/**
 * A transport failure with structure: the message, what kind of failure it was,
 * the transport stage it happened in and whether a retry could help. Reserved
 * for "the probe could not complete" (see the health-check collector rules); an
 * application result is a metric, never an error.
 */
export interface CollectorFailure {
  message: string;
  kind?: CollectorFailureKind;
  stage?: TransportStageId;
  retryable?: boolean;
}

/**
 * The error of a {@link CollectorResult}: a bare message, or a
 * {@link CollectorFailure} that carries structure.
 */
export type CollectorError = string | CollectorFailure;

/** The human message of a {@link CollectorError}. */
export function collectorErrorMessage({
  error,
}: {
  error: CollectorError;
}): string {
  return typeof error === "string" ? error : error.message;
}

/**
 * Result from a collector execution.
 */
export interface CollectorResult<TResult> {
  /** Collector-specific result data */
  result: TResult;
  /**
   * Set ONLY when the probe could not complete (a transport failure). It short
   * circuits the run to unhealthy before assertions run. Never set it for an
   * application result: record that in `result` and let assertions decide.
   */
  error?: CollectorError;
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
 * A value quoted for a collector instance name ({@link CollectorStrategy.describeInstance}):
 * one line, clipped to `max` characters, in typographic quotes. Returns
 * `undefined` for an empty value so a caller can fall back.
 */
export function quoteInstanceValue({
  value,
  max = 48,
}: {
  value: string | undefined;
  max?: number;
}): string | undefined {
  const oneLine = value?.replaceAll(/\s+/g, " ").trim();
  if (!oneLine) return undefined;
  const clipped =
    oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
  return `“${clipped}”`;
}

/** Line-comment openers, longest first (shell / SQL / JS / block comments). */
const COMMENT_MARKERS = ["/*", "//", "--", "#", "*"] as const;

/**
 * The line of a script or query that best names it, for
 * {@link CollectorStrategy.describeInstance}: the first comment's text
 * (`# check the disk` -> `check the disk`), else the first line of code.
 * Skips blank lines, a shebang and `import` lines.
 */
export function firstScriptLine({
  script,
}: {
  script: string | undefined;
}): string | undefined {
  for (const raw of script?.split("\n") ?? []) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith("#!") || /^import\s/.test(line))
      continue;
    const marker = COMMENT_MARKERS.find((candidate) =>
      line.startsWith(candidate),
    );
    if (marker === undefined) return line;
    let text = line.slice(marker.length);
    if (text.endsWith("*/")) text = text.slice(0, -2);
    text = text.replace(/^\*+/, "").trim();
    if (text.length > 0) return text;
  }
  return undefined;
}

/**
 * A URL for an instance name: no credentials, no query string (either can
 * carry a secret), no trailing slash on a bare host. A value that is not a URL
 * (e.g. a `{{ template }}`) is returned with only its query string dropped.
 */
export function urlForInstanceName({
  url,
}: {
  url: string | undefined;
}): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    return `${parsed.protocol}//${parsed.host}${path}`;
  } catch {
    return url.split("?")[0];
  }
}

/**
 * A semantic config problem found by {@link CollectorStrategy.validateConfig}.
 * `path` is relative to the collector's own config (e.g. `["numeratorField"]`).
 */
export interface CollectorConfigIssue {
  path: Array<string | number>;
  message: string;
}

/** The noun that counts one instance of a collector ("request" / "requests"). */
export interface CollectorInstanceNoun {
  singular: Text;
  plural: Text;
}

/**
 * What {@link CollectorStrategy.execute} receives. Destructure only what you
 * use: `async execute({ client }: CollectorExecuteParams<MyConfig, MyClient>)`.
 *
 * @public Types the parameter of a collector's `execute` that is declared apart from
 * it.
 */
export type CollectorExecuteParams<
  TConfig,
  TClient extends TransportClient<unknown, unknown>,
> = Parameters<CollectorStrategy<TClient, TConfig>["execute"]>[0];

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
   * Capability flags (keys of the strategy's declared `capabilities`) the
   * strategy must advertise as truthy for this collector to be offered on it.
   * Lets a collector that only works for a subset of a transport's strategies
   * (a SQL-only feature) say so declaratively. Absent: offered on every
   * strategy of a supported plugin.
   */
  requiresCapabilities?: ReadonlyArray<string>;

  /**
   * Grade a run with the contract's default rules when the entry has NO rules
   * of its own (absent or empty), on every path (scheduled run, satellite,
   * "Test now"). For a collector whose result is meaningless unrated, such as
   * a push ping: a reported failure must be unhealthy even for a check created
   * through the API or GitOps. An entry with any rule of its own is graded by
   * those rules only. Default false: every other collector with no rules is
   * healthy.
   */
  defaultRulesWhenUnruled?: boolean;

  /**
   * What ONE instance of this collector is, as a noun people count: "request"
   * for an HTTP request, "metric" for a metric window, "pod" for a pod check.
   * REQUIRED: the problem page counts a check's failing instances in it ("4 of
   * 5 requests in Checkout are slow"), so a collector that omits it does not
   * compile. Both forms are given, so an irregular plural ("query"/"queries")
   * is never guessed from the singular.
   */
  instanceNoun: CollectorInstanceNoun;

  /**
   * Links to add to the problem story of a failing check that has this
   * collector, from the entry's stored config and the check's stored strategy
   * config (read both defensively). Same contract as the strategy's
   * `storyLinks`; use it when the target is named by the collector (a pattern's
   * stream) rather than the strategy. Pure and cheap.
   */
  storyLinks?(params: {
    config: Record<string, unknown>;
    strategyConfig: Record<string, unknown>;
  }): HealthStoryLink[];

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
     * may honor it to stop early. Absent when the caller sets no timeout.
     */
    signal?: AbortSignal;
    /**
     * Register a value this collector learned DURING the run (a token it
     * extracted from a response) as a secret: the run's masker then removes it
     * from every stored result, capture and message, exactly like a resolved
     * `${{ secrets.* }}` value. Absent when the caller has no masker (a
     * collector must still mask its own output at the source).
     */
    registerSecretValue?: (value: string) => void;
  }): Promise<CollectorResult<TResult>>;

  /**
   * Optional rules this collector derives from its OWN config (a multi-step
   * flow whose steps carry their own checks). They are graded together with
   * the rules stored on the collector entry, by the same evaluator, ahead of
   * them, so the run explanation, problems and anomaly engine see one rule
   * set. Pure: no IO. Called with the entry's config AS STORED (it may predate
   * the current config version: read it defensively) and the run's raw result
   * (so a step that never ran contributes no rule); return `[]` when the
   * config cannot be read.
   */
  compileAssertions?(params: {
    config: unknown;
    result: Record<string, unknown>;
  }): ReadonlyArray<unknown>;

  /**
   * Optional: the states of the rules from {@link compileAssertions} that this
   * collector already decided while it ran, by rule id. For a collector that
   * masks sensitive values in its own result: a rule on such a value can only
   * be graded on the original, so the state reported here wins over grading the
   * masked result again. Report a state only for the exact rule that was graded
   * (the check may have been edited since the run).
   */
  settledRuleStates?(params: {
    config: unknown;
    result: Record<string, unknown>;
  }): Readonly<Record<string, RuleState>>;

  /**
   * Optional: cut a draft config down to the part that runs "up to" a named
   * step, for "Test now" of a multi-step collector. Returns the config
   * unchanged when `stepId` is unknown.
   */
  limitToStep?(params: { config: TConfig; stepId: string }): TConfig;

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
   * The name of ONE instance of this collector inside a check, from its
   * config and, when it completed, its result: `GET https://api/health`,
   * `“Player <*> was kicked from the game” pattern`. Every surface that
   * names a check item reads it (run detail tabs, the rule groups, the
   * failure headline, the AI run tools), so two instances of the same
   * collector never read alike. Implement it on every `allowMultiple`
   * collector (`scripts/run-explanation.test.ts` enforces it).
   *
   * Pure and cheap: no IO. `config` and `result` were parsed against this
   * collector's schemas, but either can be absent (a stored run of an older
   * shape, a transport failure without a result). Return `undefined` when
   * nothing identifies the instance; the platform then falls back to the
   * collector label and numbers duplicates.
   *
   * `instanceText` is the value resolved from the CURRENT config in one batch
   * by {@link CollectorStrategy.resolveInstanceText}, for a stored run whose
   * result does not carry it (a run recorded before the field existed). Use it
   * as a fallback when `result` is silent, so an old run reads by its real
   * pattern instead of "Pattern occurrence #2".
   */
  describeInstance?(params: {
    config: TConfig | undefined;
    result: TResult | undefined;
    instanceText?: string;
  }): string | undefined;

  /**
   * Resolve, for SEVERAL instances at once, the identifying text that
   * `describeInstance` reads from a result but an OLD stored result lacks,
   * from the CURRENT config (a log pattern id to its template). The platform
   * calls it ONCE per explanation with every instance's parsed config, so a
   * plugin does a single lookup for many instances (never one query per
   * instance). Return one entry per config, in order: the text, or
   * `undefined` when it cannot be resolved. Optional: a collector whose config
   * already names the instance (a URL, a service, a script line) does not need
   * it.
   */
  resolveInstanceText?(params: {
    configs: ReadonlyArray<TConfig | undefined>;
  }): Promise<ReadonlyArray<string | undefined>>;

  /**
   * Name the parts of ONE run's result that depend on this instance's config,
   * for a collector whose result has fields its contract cannot list (a
   * multi-step request stores `steps.check_out.statusCode`; only the config
   * knows the step is called "Check out"). Called when a run is READ, with
   * the current config, so runs stored by an older release read the same.
   *
   * `fields` holds every stored field and every path a rule read; answer the
   * ones you can name and leave out the rest. `error` is the stored error of
   * an instance that could not complete. A key of the config or the result must
   * never appear in the answer. Pure and cheap: no IO; `config` is absent when
   * it cannot be read (or the check no longer has this instance).
   */
  describeResult?(params: {
    config: TConfig | undefined;
    result: Record<string, unknown>;
    fields: ReadonlyArray<{ field: string; jsonPath?: string }>;
    error?: string;
  }): CollectorResultWords;

  /**
   * Incrementally merge new run data into an existing aggregate.
   * Called after each health check run for real-time aggregation.
   *
   * @param params.existing - Existing aggregated result (undefined for first run in bucket)
   * @param params.run - Data from the new run to merge
   * @returns Updated aggregated result
   */
  mergeResult(
    params: HealthCheckMergeResultParams<
      CollectorAggregate<TAggregatedFields>,
      TResult
    >,
  ): CollectorAggregate<TAggregatedFields>;
}
