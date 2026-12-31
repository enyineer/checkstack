import { unknownName } from "@checkstack/common";
import type { StatusRunFilter } from "./status-run-scope";
import {
  failingRuleSql,
  runVerdictFilterSql,
  type RunVerdictFilter,
  latestFailureSql,
} from "./run-verdict-filters";
import {
  HealthCheckConfiguration,
  CreateHealthCheckConfiguration,
  UpdateHealthCheckConfiguration,
  StateThresholds,
  HealthCheckStatus,
  SystemHealthStatus,
  RetentionConfig,
  type HealthCheckRunResult,
  type NotificationPolicy,
  NotificationPolicySchema,
  DEFAULT_NOTIFICATION_POLICY,
  notificationDefaultsSettings,
  type CollectorConfigEntry,
  type HealthcheckSignalStatuses,
  type RunStats,
  selectEffectiveRunSlices,
  isSourceSliceEffective,
  toStorableRecord,
  evaluatedRunCount,
  resolveStateThresholds,
  stateThresholdProblems,
  runSliceKeyOf,
  type RunSliceKey,
  type AssignmentDefaults,
  type AssignmentValues,
  type InheritableAssignmentField,
  readInheritedFields,
} from "@checkstack/healthcheck-common";
import {
  normalizeAssignmentDefaults,
  planDefaultsPropagation,
  readAssignmentDefaults,
  removeSatelliteFromDefaults,
  resolveAssignmentWrite,
  mergeRetentionUpdate,
  resolveRetentionWrite,
  type PropagationRewrite,
  type StoredAssignment,
} from "./assignment-inheritance";
import {
  assertValidAssertionSets,
  configurationForApi,
  carryLegacyRules,
  newCollectorEntries,
  normalizedEntries,
} from "./assertion-sets";
import { gradeSatelliteResult } from "./satellite-grading";
import type { ExplainedCheck } from "./run-explanation";
import { assertNoSatellitesForPush } from "./push-guards";
import { type HealthCheckStrategy, isPushStrategy } from "@checkstack/healthcheck-backend-api";
import { resolveCheckSecretValues } from "./check-secret-values";
import {
  liftRunCaptures,
  readRunCaptures,
  storeRunCaptures,
} from "./run-capture-store";
import { historyClausesSql, type HistoryClause } from "./history-access";
import { announceLinksChange, notifyLinksChanged } from "./links-changed";
import { summarizeRunStats } from "./run-stats.logic";
import { readRunStats, type RunStatsTable } from "./run-stats-query";
import {
  storedSecretFieldsOf,
  type SettingsService,
} from "@checkstack/backend-api";
import {
  readStoredRules,
  type InferClient,
  type Logger,
  type ReadScope,
} from "@checkstack/common";
import type { CatalogApi, Environment } from "@checkstack/catalog-common";
import {
  healthCheckConfigurations,
  systemHealthChecks,
  healthCheckRuns,
  healthCheckAggregates,
  healthCheckAnnouncedStates,
  healthCheckSystemEnvironments,
} from "./schema";
import type { VersionedStateThresholds } from "./schema";
import * as schema from "./schema";
import {
  eq,
  and,
  or,
  InferSelectModel,
  desc,
  gte,
  lte,
  isNull,
  isNotNull,
  inArray,
  asc,
  max,
  count,
  countDistinct,
  lt,
  sql,
  type SQL,
} from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { ORPCError } from "@orpc/server";
import { evaluateHealthStatus } from "./state-evaluator";
import { computeHealthState, type HealthState } from "./health-state";
import { parseHealthEntityId } from "@checkstack/healthcheck-backend-api";
import {
  stateThresholds,
  storedStateThresholds,
} from "./state-thresholds-migrations";
import { settleFutureRuns } from "./future-runs";
import { readSystemEnvironments } from "./system-environments";
import { deleteHealthCheckProblems } from "./problem-reporter";
import type { MaintenanceApi } from "@checkstack/maintenance-common";
import {
  resolveRunSlices,
  resolveSatelliteRunSlices,
} from "./effective-environments";
import { incrementHourlyAggregate } from "./realtime-aggregation";
import { readScopeSql, withScopedTransaction } from "@checkstack/backend-api";
import type { SafeDatabase } from "@checkstack/backend-api";
import type {
  HealthCheckRegistry,
  CollectorRegistry,
} from "@checkstack/healthcheck-backend-api";
import {
  aggregateCollectorData,
  extractLatencies,
  foldRunAssertionStats,
  selectTieredData,
  latencySampleCount,
  reaggregateBuckets,
  countStatuses,
  calculateLatencyStats,
  type NormalizedBucket,
} from "./aggregation-utils";
import { getHourBucketStart } from "./realtime-aggregation";
import { ASSERTIONS_AGG_KEY } from "@checkstack/healthcheck-common";
import {
  extractConfigurationSecrets,
  mergeConfigurationSecrets,
  deleteConfigurationSecrets,
  pruneOrphanedConfigurationSecrets,
  redactSecretFields,
  healthcheckConfigLockKey,
  type GetCollectorSchema,
  type HealthCheckSecretsDeps,
} from "./config-secrets";

/** Key of a learning period: of a check, or of a check on one system. */
const periodKey = (args: { configurationId: string; systemId?: string }) =>
  `${args.configurationId}|${args.systemId ?? ""}`;

/**
 * How many runs an evenly spread sample keeps of each environment at least,
 * however many there are: fewer say little about what is usual.
 */
const MIN_SAMPLED_RUNS_PER_ENVIRONMENT = 50;

/**
 * SQL for the caller's status-run visibility clauses (OR of ANDs), applied
 * before LIMIT / OFFSET. `undefined` = unrestricted; "nothing" = no row.
 */
function statusRunScopeCondition(
  scope: StatusRunFilter[] | undefined,
  table: RunStatsTable = healthCheckRuns,
): SQL | undefined | "nothing" {
  if (scope === undefined) return undefined;
  const parts: SQL[] = [];
  for (const clause of scope) {
    if (clause.systemIds?.length === 0) continue;
    if (clause.configurationIds?.length === 0) continue;
    const dims: SQL[] = [];
    if (clause.systemIds) {
      dims.push(inArray(table.systemId, clause.systemIds));
    }
    if (clause.configurationIds) {
      dims.push(inArray(table.configurationId, clause.configurationIds));
    }
    // A clause without dimensions admits every row.
    if (dims.length === 0) return undefined;
    parts.push(dims.length === 1 ? dims[0]! : and(...dims)!);
  }
  if (parts.length === 0) return "nothing";
  return parts.length === 1 ? parts[0] : or(...parts);
}

// Drizzle type helper - uses SafeDatabase to prevent relational query API usage
type Db = SafeDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Runs as the LAST statement of a write's OWN transaction, on that
 * transaction's handle. The mutation layer uses it to record an outbox event
 * (`core.resource.*`) through `tx`, so the event commits or rolls back WITH
 * the write; post-commit side effects (links-changed, problem cleanup) stay
 * after the transaction.
 */
export type InWriteTransaction<Args extends object = object> = (
  args: { tx: Tx } & Args,
) => Promise<void>;

/** The configurations a satellite scrub rewrote. */
export interface ScrubbedConfigurations {
  defaultsConfigurationIds: string[];
  assignmentConfigurationIds: string[];
}

/** Options shared by the service's configuration writes. */
export interface WriteTransactionOptions<Args extends object = object> {
  inTransaction?: InWriteTransaction<Args>;
}

type AssignmentRow = InferSelectModel<typeof systemHealthChecks>;

/** An assignment row's effective values and inherited settings. */
async function readStoredAssignment(row: AssignmentRow): Promise<StoredAssignment> {
  return {
    values: {
      stateThresholds: row.stateThresholds
        ? await stateThresholds.parse(row.stateThresholds)
        : null,
      recoverySeconds: row.recoverySeconds,
      includeLocal: row.includeLocal,
      satelliteIds: row.satelliteIds,
      environmentIds: row.environmentIds,
      notificationPolicy: row.notificationPolicy,
      retentionConfig: row.retentionConfig,
    },
    inheritedFields: readInheritedFields(row.inheritedFields),
  };
}

/** The assignment columns that hold the inheritable settings. */
function assignmentValueColumns(values: AssignmentValues) {
  return {
    stateThresholds: values.stateThresholds
      ? storedStateThresholds(values.stateThresholds)
      : null,
    recoverySeconds: values.recoverySeconds,
    includeLocal: values.includeLocal,
    satelliteIds: values.satelliteIds,
    environmentIds: values.environmentIds,
    notificationPolicy: values.notificationPolicy,
    retentionConfig: values.retentionConfig,
  };
}

interface UpdateConfigurationOptions {
  /**
   * Whether a blank/absent `x-secret` field means "keep the stored value"
   * (the UI editor round-trips the REDACTED config, so this is `true` by
   * default). GitOps is DECLARATIVE - the authored source is the whole
   * truth, so an omitted secret field means "not set". Pass `false` there
   * so absent secrets are removed rather than silently re-restored.
   */
  mergeSecrets?: boolean;
  /** Last statement of the write transaction; see {@link InWriteTransaction}. */
  inTransaction?: InWriteTransaction<{ configuration: HealthCheckConfiguration }>;
}

/** The assignment rows a check-level defaults change rewrote. */
export interface AssignmentDefaultsPropagation {
  rewrites: PropagationRewrite[];
}

/**
 * Refuse thresholds that can never be reached. A value that is already stored
 * may be sent back unchanged: it was accepted once and is lowered when read.
 */
function assertReachableThresholds({
  next,
  stored,
}: {
  next: StateThresholds | null | undefined;
  stored?: StateThresholds | null | undefined;
}): void {
  if (!next || (stored && isDeepStrictEqual(next, stored))) return;
  const problems = stateThresholdProblems({ thresholds: next });
  if (problems.length === 0) return;
  throw new ORPCError("BAD_REQUEST", {
    message: problems.map(({ message }) => message).join(" "),
  });
}

/** Raw data is rolled up into hourly, hourly into daily: each outlives the last. */
function assertRetentionOrder({
  retentionConfig: { rawRetentionDays, hourlyRetentionDays, dailyRetentionDays },
}: {
  retentionConfig: RetentionConfig;
}): void {
  if (rawRetentionDays >= hourlyRetentionDays) {
    throw new ORPCError("BAD_REQUEST", {
      message: `Raw retention (${rawRetentionDays} days) must be less than hourly retention (${hourlyRetentionDays} days)`,
    });
  }
  if (hourlyRetentionDays >= dailyRetentionDays) {
    throw new ORPCError("BAD_REQUEST", {
      message: `Hourly retention (${hourlyRetentionDays} days) must be less than daily retention (${dailyRetentionDays} days)`,
    });
  }
}

/**
 * Narrow a migrated config (typed `unknown` by the versioning chain) to a
 * spreadable record. Every registered strategy/collector config schema is an
 * object, so a successfully validated value is always object-shaped at
 * runtime; this guard keeps the type-level handling cast-free.
 */
function isConfigRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Catalog client type used to resolve human-readable system names for
// satellite assignment run-context. Optional on the service.
type CatalogClient = InferClient<typeof CatalogApi>;

// Maintenance client type used to fold suppression-agnostic maintenance
// state into the health-state snapshot. Optional on the read path.
type MaintenanceClient = InferClient<typeof MaintenanceApi>;

/**
 * One independently-evaluated run stream of a check: an (environment, source)
 * pair. Surfaced so the system page can show WHICH location is failing instead
 * of one combined verdict - a check that is green locally and red from a
 * satellite is a genuinely different situation from one that is red everywhere.
 */
interface SystemCheckSliceStatus {
  /** `null` for the env-less slice. */
  environmentId: string | null;
  /** `null` for the local core; a satellite id otherwise. */
  sourceId: string | null;
  /** The source's display name as recorded on its runs, when it had one. */
  sourceLabel?: string;
  status: SystemHealthStatus;
  runsConsidered: number;
  lastRunAt?: Date;
}

interface SystemCheckStatus {
  configurationId: string;
  configurationName: string;
  /** `unknown` when this check has produced no runs to evaluate. */
  status: SystemHealthStatus;
  runsConsidered: number;
  lastRunAt?: Date;
  /** (environment, source) slices this check currently fans out to (>= 1). */
  sliceCount: number;
  /** How many of {@link sliceCount} slices are currently non-healthy. */
  failingSliceCount: number;
  /**
   * The per-slice breakdown behind {@link status}. Empty when the check has
   * produced no runs at all (there is nothing to break down).
   */
  slices: SystemCheckSliceStatus[];
}

interface SystemHealthStatusResponse {
  /** `unknown` when no check contributed a signal. */
  status: SystemHealthStatus;
  evaluatedAt: Date;
  checkStatuses: SystemCheckStatus[];
}

/** One satellite result, graded and safe to store. */
export interface ProcessedSatelliteResult {
  status: HealthCheckStatus;
  resultRecord: Record<string, unknown>;
  /** The check's display name, resolved for the subscriber notification. */
  configName: string;
}

/** The assignments, joined with their check, that a satellite runs now. */
const runsOnSatellite = (satelliteId: string) =>
  and(
    eq(systemHealthChecks.enabled, true),
    eq(healthCheckConfigurations.paused, false),
    sql`${systemHealthChecks.satelliteIds} @> ${JSON.stringify([satelliteId])}::jsonb`,
  );

/** A total order for paging run history: the id breaks ties of the timestamp. */
function runHistoryOrder({ sortOrder }: { sortOrder: "asc" | "desc" }) {
  const direction = sortOrder === "desc" ? desc : asc;
  return [direction(healthCheckRuns.timestamp), direction(healthCheckRuns.id)];
}

export class HealthCheckService {
  constructor(
    private db: Db,
    private registry: HealthCheckRegistry,
    private collectorRegistry: CollectorRegistry,
    /**
     * Optional — only required by code paths that resolve platform
     * defaults (notification policy fallback). When absent, callers
     * fall back to the compile-time `DEFAULT_NOTIFICATION_POLICY`.
     * Kept optional so existing GitOps-only / test constructions don't
     * have to plumb it through.
     */
    private settings?: SettingsService,
    /**
     * Optional — used to resolve human-readable system names when building
     * satellite assignment run-context. When absent (e.g. GitOps-only /
     * test constructions), `systemName` reads "Unknown system".
     */
    private catalogClient?: CatalogClient,
    /**
     * Optional — the secrets channel for config credentials. When present,
     * every write extracts inline `x-secret` values into internal secrets
     * (the stored row holds only markers / `${{ secrets.* }}` references)
     * and updates merge blank/absent secrets from the stored row. MUST be
     * provided on every construction that serves writes (router, gitops);
     * kept optional only for read-path and test constructions.
     */
    private secrets?: HealthCheckSecretsDeps,
  ) {}

  /** Schema lookup for a collector entry, or undefined when unregistered. */
  private getCollectorSchema: GetCollectorSchema = (collectorId) =>
    this.collectorRegistry.getCollector(collectorId)?.collector.config.schema;

  /**
   * The interval to store. A push check has no timer, so the strategy's
   * expected gap between calls replaces whatever the caller sent (30 days at
   * most); every other strategy keeps the caller's value.
   */
  private storedInterval({
    strategyId,
    config,
    requested,
  }: {
    strategyId: string;
    config: unknown;
    requested: number;
  }): number {
    const strategy = this.registry.getStrategy(strategyId);
    if (!isPushStrategy({ strategy })) return requested;
    try {
      const expected = strategy?.expectedIntervalSeconds?.(config);
      if (expected === undefined) return requested;
      return Math.min(Math.max(1, Math.round(expected)), 30 * 24 * 3600);
    } catch {
      return requested;
    }
  }

  /** The registered strategy of a stored check (for its problem-story links). */
  getStrategy(strategyId: string): ReturnType<HealthCheckRegistry["getStrategy"]> {
    return this.registry.getStrategy(strategyId);
  }

  /** Schema lookup for a strategy, or undefined when unregistered. */
  private getStrategySchema(strategyId: string) {
    return this.registry.getStrategy(strategyId)?.config.schema;
  }

  /**
   * Resolve the platform-wide notification policy defaults
   * (`notificationDefaultsSettings`). Returns the compile-time defaults when
   * no settings service was provided or nothing has ever been saved. The
   * get / update procedures are served by the platform.
   */
  async getPlatformNotificationDefaults(): Promise<NotificationPolicy> {
    if (!this.settings) {
      return DEFAULT_NOTIFICATION_POLICY;
    }
    return this.settings.get(notificationDefaultsSettings);
  }

  async createConfiguration(
    input: CreateHealthCheckConfiguration,
    options?: WriteTransactionOptions<{ id: string }>,
  ): Promise<HealthCheckConfiguration> {
    // Rules are validated against each collector's result contract (invalid
    // regex / path / field rejected at save) and stored with stable ids.
    const data = {
      ...input,
      collectors: newCollectorEntries({
        collectors: input.collectors,
        collectorRegistry: this.collectorRegistry,
      }),
    };
    assertNoSatellitesForPush({
      strategy: this.registry.getStrategy(input.strategyId),
      satelliteIds: input.assignmentDefaults?.satelliteIds,
    });
    assertReachableThresholds({ next: input.assignmentDefaults?.stateThresholds });
    // Generate the id up front: secret extraction keys internal secrets by
    // configuration id, and the raw values must never reach the row insert.
    const id = crypto.randomUUID();
    let configToStore = data.config;
    let collectorsToStore = data.collectors;

    // Gate extraction on `this.secrets` alone, NOT on the strategy being
    // registered: extractConfigurationSecrets handles an undefined strategy
    // schema (passing the strategy config through untouched) while STILL
    // extracting every registered collector's secrets. Gating on strategySchema
    // would store a registered collector's inline secret as plaintext at rest
    // when the strategy is unregistered - the leak updateConfiguration avoids.
    const strategySchema = this.getStrategySchema(data.strategyId);
    if (this.secrets) {
      const extracted = await extractConfigurationSecrets({
        configurationId: id,
        strategySchema,
        config: data.config,
        collectors: data.collectors,
        getCollectorSchema: this.getCollectorSchema,
        internalSecrets: this.secrets.internalSecrets,
      });
      configToStore = extracted.config;
      collectorsToStore = extracted.collectors;
    }

    try {
      const config = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(healthCheckConfigurations)
          .values({
            id,
            name: data.name,
            strategyId: data.strategyId,
            config: configToStore,
            collectors: collectorsToStore ?? undefined,
            intervalSeconds: this.storedInterval({
              strategyId: data.strategyId,
              config: data.config,
              requested: data.intervalSeconds,
            }),
            isTemplate: false, // Defaulting for now
            assignmentDefaults:
              normalizeAssignmentDefaults(data.assignmentDefaults) ?? null,
          })
          .returning();
        await options?.inTransaction?.({ tx, id: row.id });
        return row;
      });
      return this.mapConfig(config);
    } catch (error) {
      // The insert never committed, so the just-extracted internal secrets are
      // now orphaned (a config id that owns no row). Delete them so a failed
      // create leaves nothing dangling in the store.
      await this.cleanupExtractedSecrets({
        id,
        config: configToStore,
        collectors: collectorsToStore,
      });
      throw error;
    }
  }

  async getConfiguration(
    id: string,
  ): Promise<HealthCheckConfiguration | undefined> {
    const [config] = await this.db
      .select()
      .from(healthCheckConfigurations)
      .where(eq(healthCheckConfigurations.id, id));
    return config ? this.mapConfig(config) : undefined;
  }

  /**
   * The settings of each listed check that explaining its runs reads
   * (`withRunExplanations`). One query for the whole page.
   */
  async getExplainedChecks({
    ids,
  }: {
    ids: ReadonlyArray<string>;
  }): Promise<Map<string, ExplainedCheck>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select({
        id: healthCheckConfigurations.id,
        strategyId: healthCheckConfigurations.strategyId,
        config: healthCheckConfigurations.config,
        collectors: healthCheckConfigurations.collectors,
      })
      .from(healthCheckConfigurations)
      .where(inArray(healthCheckConfigurations.id, unique));
    return new Map(
      rows.map(({ id, strategyId, config, collectors }) => [
        id,
        { strategyId, config, collectors: collectors ?? [] },
      ]),
    );
  }

  /**
   * id -> name of the given configurations (one query), so a run list can
   * name its check instead of showing an id. Unknown ids are absent.
   */

  async getConfigurationNames({
    ids,
  }: {
    ids: ReadonlyArray<string>;
  }): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select({
        id: healthCheckConfigurations.id,
        name: healthCheckConfigurations.name,
      })
      .from(healthCheckConfigurations)
      .where(inArray(healthCheckConfigurations.id, unique));
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  /**
   * Resolve the per-environment slices a (system, config) assignment should
   * enqueue for a ONE-OFF run (the `run_now` automation). Returns the list of
   * environment ids to run, `[null]` for a single env-less run, or `[]` when
   * the assignment names only environments the system is not in. The same
   * resolution as the recurring schedule, so a manual run covers exactly its
   * slices. Throws when the system's environments cannot be read: a guess would
   * run the check against a target nobody chose.
   */
  async resolveEnqueueEnvironmentIds(props: {
    systemId: string;
    configurationId: string;
    catalogClient: CatalogClient;
  }): Promise<(string | null)[]> {
    const { systemId, configurationId, catalogClient } = props;
    const [assignment] = await this.db
      .select({ environmentIds: systemHealthChecks.environmentIds })
      .from(systemHealthChecks)
      .where(
        and(
          eq(systemHealthChecks.systemId, systemId),
          eq(systemHealthChecks.configurationId, configurationId),
        ),
      );

    return resolveRunSlices({
      environmentIds: assignment?.environmentIds,
      membership: await catalogClient.resolveSystemEnvironments({ systemId }),
    }).map((slice) => slice?.id ?? null);
  }

  /**
   * Redact a configuration for a UI/AI read: every `x-secret` field is
   * removed from the strategy config and each collector config. Stored
   * values, `${{ secrets.* }}` references, and even internal markers never
   * leave the backend; the editor treats the absent field as
   * "keep existing" (`keepExistingSecretFields`).
   */
  redactConfiguration(
    configuration: HealthCheckConfiguration,
  ): HealthCheckConfiguration {
    // FAIL CLOSED on an unregistered strategy/collector (plugin uninstalled):
    // without its schema we cannot know which fields are secret, so return an
    // empty config rather than a possibly-secret-bearing one.
    const strategySchema = this.getStrategySchema(configuration.strategyId);
    const config = strategySchema
      ? redactSecretFields({ schema: strategySchema, config: configuration.config })
      : {};
    const collectors = configuration.collectors?.map((entry) => {
      const schema = this.getCollectorSchema(entry.collectorId);
      if (!schema) return { ...entry, config: {} };
      return { ...entry, config: redactSecretFields({ schema, config: entry.config }) };
    });
    // Tell the editor which secret fields ACTUALLY have a stored value (computed
    // from the pre-redaction config), so a never-set optional secret does not
    // show a misleading "a secret is stored" hint / Clear affordance.
    const configuredSecrets = {
      strategy: strategySchema
        ? storedSecretFieldsOf({
            schema: strategySchema,
            data: configuration.config,
          })
        : [],
      collectors: Object.fromEntries(
        (configuration.collectors ?? []).map((entry) => {
          const schema = this.getCollectorSchema(entry.collectorId);
          return [
            entry.id,
            schema
              ? storedSecretFieldsOf({ schema, data: entry.config })
              : [],
          ];
        }),
      ),
    };
    return { ...configuration, config, collectors, configuredSecrets };
  }

  async getConfigurationRedacted(
    id: string,
  ): Promise<HealthCheckConfiguration | undefined> {
    const configuration = await this.getConfiguration(id);
    return configuration ? configurationForApi(this.redactConfiguration(configuration)) : undefined;
  }

  async getConfigurationsRedacted({
    scope,
  }: { scope?: ReadScope } = {}): Promise<HealthCheckConfiguration[]> {
    const configurations = await this.getConfigurations({ scope });
    return configurations.map((c) => configurationForApi(this.redactConfiguration(c)));
  }

  async updateConfiguration(
    id: string,
    input: UpdateHealthCheckConfiguration,
    options?: UpdateConfigurationOptions,
  ): Promise<HealthCheckConfiguration | undefined> {
    const result = await this.updateConfigurationDetailed(id, input, options);
    return result?.configuration;
  }

  /**
   * {@link updateConfiguration}, also reporting the assignment rows a change
   * of `assignmentDefaults` rewrote (in the same transaction as the config
   * row), so the caller can run the per-system side effects an assignment
   * write needs (reschedule, satellite resync, status recompute).
   */
  async updateConfigurationDetailed(
    id: string,
    requested: UpdateHealthCheckConfiguration,
    options?: UpdateConfigurationOptions,
  ): Promise<
    | { configuration: HealthCheckConfiguration; propagation: AssignmentDefaultsPropagation }
    | undefined
  > {
    const mergeSecrets = options?.mergeSecrets ?? true;
    const stored = requested.collectors ? await this.getConfiguration(id) : undefined;
    const input: UpdateHealthCheckConfiguration = requested.collectors
      ? {
          ...requested,
          collectors: carryLegacyRules({
            collectors: requested.collectors,
            stored: stored?.collectors,
          }),
        }
      : requested;
    assertValidAssertionSets({
      collectors: input.collectors,
      stored: stored?.collectors,
      collectorRegistry: this.collectorRegistry,
    });
    // Check-level defaults may name satellites; a push check has none.
    if (input.assignmentDefaults?.satelliteIds?.length) {
      const stored = input.strategyId ? undefined : await this.getConfiguration(id);
      const strategyId = input.strategyId ?? stored?.strategyId;
      assertNoSatellitesForPush({
        strategy: strategyId ? this.registry.getStrategy(strategyId) : undefined,
        satelliteIds: input.assignmentDefaults.satelliteIds,
      });
    }
    // Turning a check into a push check while satellites are assigned to it
    // would leave assignments nothing can run.
    const nextStrategy = input.strategyId
      ? this.registry.getStrategy(input.strategyId)
      : undefined;
    if (isPushStrategy({ strategy: nextStrategy })) {
      const assigned = await this.db
        .select({ satelliteIds: systemHealthChecks.satelliteIds })
        .from(systemHealthChecks)
        .where(eq(systemHealthChecks.configurationId, id));
      assertNoSatellitesForPush({
        strategy: nextStrategy,
        satelliteIds: assigned.flatMap((row) => row.satelliteIds ?? []),
      });
    }
    const data: UpdateHealthCheckConfiguration = input.collectors
      ? { ...input, collectors: normalizedEntries(input.collectors) }
      : input;

    const applyUpdate = async (): Promise<
      | { configuration: HealthCheckConfiguration; propagation: AssignmentDefaultsPropagation }
      | undefined
    > => {
      let body = data;
      // Deferred until AFTER the row is written: deletes internal secrets
      // orphaned by this edit (a cleared / declaratively-removed field, an
      // inline secret swapped for a reference, a removed collector). Post-write
      // means a crash can never leave the row pointing at a marker whose secret
      // we already deleted (a dangling marker fails closed at run time).
      let pruneOrphans: (() => Promise<void>) | undefined;

      if (this.secrets && (data.config || data.collectors)) {
        // The editor round-trips the REDACTED config, so blank/absent secrets
        // mean "keep existing": restore them from the stored row BEFORE
        // extraction (restored markers pass through extraction untouched).
        const stored = await this.getConfiguration(id);
        if (stored) {
          const strategyId = data.strategyId ?? stored.strategyId;
          const strategySchema = this.getStrategySchema(strategyId);

          // Preserve an UNREGISTERED collector entry's stored config: a read
          // redacts it to `{}` (fail-closed), and the editor round-trips that
          // back - never persist the `{}` over the stored config.
          const storedById = new Map(
            (stored.collectors ?? []).map((entry) => [entry.id, entry]),
          );
          const sanitizedCollectors = data.collectors?.map((entry) => {
            if (this.getCollectorSchema(entry.collectorId)) return entry;
            const storedEntry = storedById.get(entry.id);
            return storedEntry
              ? { ...entry, config: storedEntry.config }
              : entry;
          });

          // Strategy config: registered -> merge/extract (or wholesale for
          // gitops); UNREGISTERED -> preserve the stored config (we have no
          // schema to merge/extract/validate it). REGISTERED COLLECTORS are
          // processed via their OWN schemas regardless of strategy
          // registration, so a registered collector under an unregistered
          // strategy still extracts its secrets (no plaintext-at-rest, no wipe).
          const incomingStrategyConfig = strategySchema
            ? (data.config ?? stored.config)
            : stored.config;

          // UI keeps existing secrets (blank = keep); GitOps applies the
          // authored config wholesale so an omitted secret is genuinely removed.
          const merged = mergeSecrets
            ? mergeConfigurationSecrets({
                strategySchema,
                incomingConfig: incomingStrategyConfig,
                storedConfig: stored.config,
                incomingCollectors: sanitizedCollectors,
                storedCollectors: stored.collectors,
                getCollectorSchema: this.getCollectorSchema,
              })
            : { config: incomingStrategyConfig, collectors: sanitizedCollectors };

          const extracted = await extractConfigurationSecrets({
            configurationId: id,
            strategySchema,
            config: merged.config,
            collectors: merged.collectors,
            getCollectorSchema: this.getCollectorSchema,
            internalSecrets: this.secrets.internalSecrets,
          });
          body = {
            ...data,
            ...(data.config ? { config: extracted.config } : {}),
            ...(data.collectors ? { collectors: extracted.collectors } : {}),
          };

          // A partial update only changes provided fields, so the effective new
          // state of an omitted field is the stored one (unchanged, no orphan).
          const newConfig = data.config ? extracted.config : stored.config;
          const newCollectors = data.collectors
            ? extracted.collectors
            : stored.collectors;
          const secrets = this.secrets;
          pruneOrphans = async () => {
            await pruneOrphanedConfigurationSecrets({
              configurationId: id,
              oldConfig: stored.config,
              newConfig,
              oldCollectors: stored.collectors,
              newCollectors,
              internalSecrets: secrets.internalSecrets,
            });
          };
        }
      }

      const { assignmentDefaults, ...parts } = body;
      // A push check's stored interval follows its schedule (see storedInterval).
      const rest = { ...parts };
      if (parts.config !== undefined || parts.strategyId !== undefined) {
        const current = await this.getConfiguration(id);
        const strategyId = parts.strategyId ?? current?.strategyId;
        if (
          strategyId &&
          isPushStrategy({ strategy: this.registry.getStrategy(strategyId) })
        ) {
          rest.intervalSeconds = this.storedInterval({
            strategyId,
            config: parts.config ?? current?.config,
            requested: parts.intervalSeconds ?? current?.intervalSeconds ?? 60,
          });
        }
      }
      // The hook runs as the LAST statement of the write transaction and only
      // for a row that exists (a missing id announces nothing).
      let mapped: HealthCheckConfiguration | undefined;
      const runHook = async (tx: Tx, row: typeof healthCheckConfigurations.$inferSelect | undefined) => {
        if (!row) return;
        mapped = await this.mapConfig(row);
        await options?.inTransaction?.({ tx, configuration: mapped });
      };
      const { config, rewrites } =
        assignmentDefaults === undefined
          ? await this.db.transaction(async (tx) => {
              const [updated] = await tx
                .update(healthCheckConfigurations)
                .set({ ...rest, updatedAt: new Date() })
                .where(eq(healthCheckConfigurations.id, id))
                .returning();
              await runHook(tx, updated);
              return { config: updated, rewrites: [] };
            })
          : // A defaults change rewrites every inheriting assignment in the
            // SAME transaction, so no reader ever sees new defaults with old
            // per-system values (or the reverse).
            await this.db.transaction(async (tx) => {
              const [before] = await tx
                .select({ assignmentDefaults: healthCheckConfigurations.assignmentDefaults })
                .from(healthCheckConfigurations)
                .where(eq(healthCheckConfigurations.id, id))
                .for("update");
              assertReachableThresholds({
                next: assignmentDefaults?.stateThresholds,
                stored: readAssignmentDefaults(before?.assignmentDefaults)?.stateThresholds,
              });
              const [updated] = await tx
                .update(healthCheckConfigurations)
                .set({
                  ...rest,
                  assignmentDefaults:
                    normalizeAssignmentDefaults(assignmentDefaults) ?? null,
                  updatedAt: new Date(),
                })
                .where(eq(healthCheckConfigurations.id, id))
                .returning();
              const propagated =
                updated && before
                  ? await this.propagateAssignmentDefaults({
                      tx,
                      configurationId: id,
                      previous: readAssignmentDefaults(before.assignmentDefaults),
                      next: readAssignmentDefaults(updated.assignmentDefaults),
                    })
                  : [];
              await runHook(tx, updated);
              return { config: updated, rewrites: propagated };
            });

      // The row now holds the new markers; delete the internal secrets this
      // edit orphaned. Post-write so a dangling marker can never outlive its
      // secret.
      if (config) await pruneOrphans?.();

      return config
        ? {
            configuration: mapped ?? (await this.mapConfig(config)),
            propagation: { rewrites },
          }
        : undefined;
    };

    // Serialize the read-modify-write-prune per config id so a concurrent
    // writer to the SAME id (e.g. a UI edit racing a GitOps reconcile across
    // pods) cannot have its just-written secret deleted by this writer's stale
    // orphan-prune, which would leave a dangling marker. Only needed on the
    // secret-bearing path and only when a cluster-wide lock is wired.
    const lock = this.secrets?.advisoryLock;
    if (lock && (data.config || data.collectors)) {
      return lock.withXactLock({
        key: healthcheckConfigLockKey(id),
        fn: applyUpdate,
      });
    }
    return applyUpdate();
  }

  /**
   * Restore a stored config's secrets into a proposed (redacted) config so it
   * can be deep-validated as an UPDATE without spuriously failing a
   * required-secret check. Mirrors the merge `updateConfiguration` does
   * before persisting, so validate and apply agree; the restored values are
   * used only for validation and never returned to the caller. Returns the
   * proposed config unchanged when the id is unknown or secrets are not wired.
   */
  async restoreSecretsForValidation({
    existingConfigurationId,
    strategyId,
    config,
    collectors,
  }: {
    existingConfigurationId: string;
    strategyId: string;
    config: Record<string, unknown>;
    collectors: CollectorConfigEntry[] | undefined;
  }): Promise<{
    config: Record<string, unknown>;
    collectors: CollectorConfigEntry[] | undefined;
  }> {
    const strategySchema = this.getStrategySchema(strategyId);
    const stored = await this.getConfiguration(existingConfigurationId);
    if (!strategySchema || !stored) return { config, collectors };
    return mergeConfigurationSecrets({
      strategySchema,
      incomingConfig: config,
      storedConfig: stored.config,
      incomingCollectors: collectors,
      storedCollectors: stored.collectors,
      getCollectorSchema: this.getCollectorSchema,
    });
  }

  async deleteConfiguration(
    id: string,
    options?: WriteTransactionOptions,
  ): Promise<void> {
    const applyDelete = async (): Promise<void> => {
      // Clean up the internal secrets the stored markers point at BEFORE the
      // row disappears (the markers are the only index into them). Schema-free,
      // so an uninstalled strategy/collector plugin does NOT leave its secrets
      // orphaned - marker enumeration does not depend on the plugin being loaded.
      if (this.secrets) {
        const stored = await this.getConfiguration(id);
        if (stored) {
          await deleteConfigurationSecrets({
            configurationId: id,
            config: stored.config,
            collectors: stored.collectors,
            internalSecrets: this.secrets.internalSecrets,
          });
        }
      }
      await this.db.transaction(async (tx) => {
        await tx
          .delete(healthCheckConfigurations)
          .where(eq(healthCheckConfigurations.id, id));
        await options?.inTransaction?.({ tx });
      });
    };

    // Serialize delete under the SAME per-config lock updateConfiguration uses,
    // so a concurrent update on this id cannot interleave: a delete reading the
    // pre-update row would clean up the OLD markers and drop the row while the
    // update writes a fresh internal secret, orphaning it. Delete and update of
    // one id must be mutually exclusive.
    const lock = this.secrets?.advisoryLock;
    await (lock
      ? lock.withXactLock({
          key: healthcheckConfigLockKey(id),
          fn: applyDelete,
        })
      : applyDelete());
    // The delete cascades the configuration's assignment rows.
    await notifyLinksChanged();
    await deleteHealthCheckProblems({ match: { configurationId: id } });
  }

  /**
   * Delete internal secrets extracted for a config whose row insert did NOT
   * commit (a rolled-back create), so a failed create never orphans the
   * secrets it extracted. Best-effort: swallows cleanup errors so the original
   * insert error is the one surfaced.
   */
  private async cleanupExtractedSecrets({
    id,
    config,
    collectors,
  }: {
    id: string;
    config: Record<string, unknown>;
    collectors: CollectorConfigEntry[] | undefined;
  }): Promise<void> {
    if (!this.secrets) return;
    try {
      await deleteConfigurationSecrets({
        configurationId: id,
        config,
        collectors,
        internalSecrets: this.secrets.internalSecrets,
      });
    } catch {
      // Ignore: the create already failed; surfacing a cleanup error would mask
      // the real cause. The orphan (if any) is a harmless encrypted blob.
    }
  }

  async pauseConfiguration(
    id: string,
    options?: WriteTransactionOptions,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(healthCheckConfigurations)
        .set({ paused: true, updatedAt: new Date() })
        .where(eq(healthCheckConfigurations.id, id));
      await options?.inTransaction?.({ tx });
    });
  }

  async resumeConfiguration(
    id: string,
    options?: WriteTransactionOptions,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(healthCheckConfigurations)
        .set({ paused: false, updatedAt: new Date() })
        .where(eq(healthCheckConfigurations.id, id));
      await options?.inTransaction?.({ tx });
    });
  }

  /**
   * Every configuration id (bare select, no migrate/redact). Candidate set for
   * the status-run row rule (see status-run-scope.ts).
   */
  async getConfigurationIds(): Promise<string[]> {
    const rows = await this.db
      .select({ id: healthCheckConfigurations.id })
      .from(healthCheckConfigurations);
    return rows.map((row) => row.id);
  }

  async getConfigurations({
    scope,
  }: { scope?: ReadScope } = {}): Promise<HealthCheckConfiguration[]> {
    const configs = await this.db
      .select()
      .from(healthCheckConfigurations)
      .where(
        scope
          ? readScopeSql({ scope, column: healthCheckConfigurations.id })
          : undefined,
      );
    return Promise.all(configs.map((c) => this.mapConfig(c)));
  }

  async associateSystem(
    props: {
    systemId: string;
    configurationId: string;
    enabled?: boolean;
    stateThresholds?: StateThresholds;
    satelliteIds?: string[];
    /**
     * Per-SATELLITE environment scoping. Absent key = that satellite runs every
     * environment the assignment resolves to; `[]` = one env-less run on it;
     * non-empty = those ids, intersected with `environmentIds` (a satellite can
     * narrow the assignment's scope, never widen it).
     */
    satelliteEnvironmentIds?: Record<string, string[] | null>;
    /**
     * Per-assignment environment selector. `null` = all current environments;
     * `[]` = opt out (env-less); non-empty = those ids. `null` and `[]` are
     * stored distinctly so the run-time resolver can tell "all" from "opt
     * out". `undefined` keeps the stored value (`null` on insert).
     */
    environmentIds?: string[] | null;
    includeLocal?: boolean;
    /** An omitted field keeps its value. */
    notificationPolicy?: Partial<NotificationPolicy>;
    /**
     * Recovery time in seconds. `null` = Automatic; `undefined` = keep the
     * stored value on update (Automatic on insert).
     */
    recoverySeconds?: number | null;
    /**
     * The settings that follow the check's `assignmentDefaults`. Omitted: a
     * new assignment inherits every setting this call does not name, an
     * existing one keeps what it inherited minus what this call names (see
     * `resolveInheritedFields`). Values sent for an inherited setting are
     * replaced by the defaults' values.
     */
    inherit?: InheritableAssignmentField[];
  },
    options?: WriteTransactionOptions,
  ): Promise<{ enabled: boolean }> {
    const {
      systemId,
      configurationId,
      satelliteEnvironmentIds,
      inherit,
    } = props;

    const enabled = await this.db.transaction(async (tx) => {
      // Lock the configuration row: a concurrent defaults change rewrites the
      // inheriting assignments under the same row lock, so this write either
      // sees the new defaults or is rewritten by that change.
      const [configuration] = await tx
        .select({
          assignmentDefaults: healthCheckConfigurations.assignmentDefaults,
          strategyId: healthCheckConfigurations.strategyId,
        })
        .from(healthCheckConfigurations)
        .where(eq(healthCheckConfigurations.id, configurationId))
        .for("update");
      const [existingRow] = await tx
        .select()
        .from(systemHealthChecks)
        .where(
          and(
            eq(systemHealthChecks.systemId, systemId),
            eq(systemHealthChecks.configurationId, configurationId),
          ),
        );
      const existing = existingRow ? await readStoredAssignment(existingRow) : undefined;
      assertReachableThresholds({
        next: props.stateThresholds,
        stored: existing?.values.stateThresholds,
      });
      const { values, inheritedFields } = resolveAssignmentWrite({
        existing,
        body: props,
        inherit,
        defaults: readAssignmentDefaults(configuration?.assignmentDefaults),
      });
      // A push check is called BY its job: no satellite can probe it.
      if (configuration) {
        assertNoSatellitesForPush({
          strategy: this.registry.getStrategy(configuration.strategyId),
          satelliteIds: values.satelliteIds,
        });
      }
      const columns = {
        ...assignmentValueColumns(values),
        inheritedFields,
        enabled: props.enabled ?? existingRow?.enabled ?? true,
      };

      await tx
        .insert(systemHealthChecks)
        .values({
          systemId,
          configurationId,
          ...columns,
          satelliteEnvironmentIds: satelliteEnvironmentIds ?? undefined,
        })
        .onConflictDoUpdate({
          target: [
            systemHealthChecks.systemId,
            systemHealthChecks.configurationId,
          ],
          set: {
            ...columns,
            satelliteEnvironmentIds: satelliteEnvironmentIds ?? undefined,
            updatedAt: new Date(),
          },
        });
      await options?.inTransaction?.({ tx });
      return columns.enabled;
    });
    await notifyLinksChanged();
    return { enabled };
  }

  /**
   * The settings an assignment inherits from its check's defaults, or
   * `undefined` when the system is not assigned the check.
   */
  async getInheritedFields({
    systemId,
    configurationId,
  }: {
    systemId: string;
    configurationId: string;
  }): Promise<InheritableAssignmentField[] | undefined> {
    const [row] = await this.db
      .select({ inheritedFields: systemHealthChecks.inheritedFields })
      .from(systemHealthChecks)
      .where(
        and(
          eq(systemHealthChecks.systemId, systemId),
          eq(systemHealthChecks.configurationId, configurationId),
        ),
      );
    return row ? readInheritedFields(row.inheritedFields) : undefined;
  }

  /**
   * Rewrite every assignment of a configuration that inherits a setting whose
   * default changed (inside the caller's transaction). Overrides are never
   * touched. Returns the rewritten rows for the caller's side effects.
   */
  private async propagateAssignmentDefaults({
    tx,
    configurationId,
    previous,
    next,
  }: {
    tx: Tx;
    configurationId: string;
    previous: AssignmentDefaults | undefined;
    next: AssignmentDefaults | undefined;
  }): Promise<PropagationRewrite[]> {
    const rows = await tx
      .select()
      .from(systemHealthChecks)
      .where(eq(systemHealthChecks.configurationId, configurationId))
      .for("update");
    const assignments = await Promise.all(
      rows.map(async (row) => ({
        systemId: row.systemId,
        enabled: row.enabled,
        ...(await readStoredAssignment(row)),
      })),
    );
    const rewrites = planDefaultsPropagation({ previous, next, assignments });
    for (const rewrite of rewrites) {
      await tx
        .update(systemHealthChecks)
        .set({ ...assignmentValueColumns(rewrite.values), updatedAt: new Date() })
        .where(
          and(
            eq(systemHealthChecks.systemId, rewrite.systemId),
            eq(systemHealthChecks.configurationId, configurationId),
          ),
        );
    }
    return rewrites;
  }

  /**
   * Atomically create a health-check configuration AND assign it to a system in
   * a single transaction. Backs the `createAndAssign` RPC: the common 1-1
   * onboarding case ("this system gets one check") can never leave a dormant,
   * unassigned check because the config row and its `systemHealthChecks`
   * assignment row commit together or not at all. Scheduling of the first run
   * is the caller's (router's) responsibility, mirroring `associateSystem`.
   */
  async createAndAssign(
    props: {
    configuration: CreateHealthCheckConfiguration;
    systemId: string;
    enabled?: boolean;
    stateThresholds?: StateThresholds;
    satelliteIds?: string[];
    /**
     * Per-SATELLITE environment scoping. Absent key = that satellite runs every
     * environment the assignment resolves to; `[]` = one env-less run on it;
     * non-empty = those ids, intersected with `environmentIds` (a satellite can
     * narrow the assignment's scope, never widen it).
     */
    satelliteEnvironmentIds?: Record<string, string[] | null>;
    /**
     * Per-assignment environment selector. `null` (or `undefined`) = all
     * current environments; `[]` = opt out (env-less); non-empty = those ids.
     */
    environmentIds?: string[] | null;
    includeLocal?: boolean;
    notificationPolicy?: NotificationPolicy;
    /** Recovery time in seconds; `null`/absent = Automatic. */
    recoverySeconds?: number | null;
    /** The settings that follow the new check's defaults (see associateSystem). */
    inherit?: InheritableAssignmentField[];
  },
    options?: WriteTransactionOptions<{ id: string }>,
  ): Promise<HealthCheckConfiguration> {
    const {
      configuration,
      systemId,
      enabled = true,
      satelliteEnvironmentIds,
      inherit,
    } = props;
    const collectors = newCollectorEntries({
      collectors: configuration.collectors,
      collectorRegistry: this.collectorRegistry,
    });

    assertReachableThresholds({ next: configuration.assignmentDefaults?.stateThresholds });
    assertReachableThresholds({ next: props.stateThresholds });
    // The new assignment inherits every setting the call does not name (or
    // exactly `inherit`), taking the new check's defaults for those.
    const assignmentDefaults = normalizeAssignmentDefaults(
      configuration.assignmentDefaults,
    );
    const assignment = resolveAssignmentWrite({
      existing: undefined,
      body: props,
      inherit,
      defaults: assignmentDefaults,
    });
    assertNoSatellitesForPush({
      strategy: this.registry.getStrategy(configuration.strategyId),
      satelliteIds: assignment.values.satelliteIds,
    });

    // Extract inline secrets into the encrypted internal store BEFORE insert -
    // identical to createConfiguration. Without this, the first-check wizard
    // and the AI propose tool (both createAndAssign callers) would persist
    // credentials as plaintext. The id is generated up front so the internal
    // secrets can be keyed by it.
    const id = crypto.randomUUID();
    let configToStore = configuration.config;
    let collectorsToStore = collectors;
    // Gate on `this.secrets` alone (see createConfiguration): gating on
    // strategySchema would leave a registered collector's inline secret as
    // plaintext at rest when the strategy is unregistered.
    const strategySchema = this.getStrategySchema(configuration.strategyId);
    if (this.secrets) {
      const extracted = await extractConfigurationSecrets({
        configurationId: id,
        strategySchema,
        config: configuration.config,
        collectors,
        getCollectorSchema: this.getCollectorSchema,
        internalSecrets: this.secrets.internalSecrets,
      });
      configToStore = extracted.config;
      collectorsToStore = extracted.collectors;
    }

    let created: typeof healthCheckConfigurations.$inferSelect;
    try {
      created = await this.db.transaction(async (tx) => {
        const [config] = await tx
          .insert(healthCheckConfigurations)
          .values({
            id,
            name: configuration.name,
            strategyId: configuration.strategyId,
            config: configToStore,
            collectors: collectorsToStore ?? undefined,
            intervalSeconds: this.storedInterval({
              strategyId: configuration.strategyId,
              config: configuration.config,
              requested: configuration.intervalSeconds,
            }),
            isTemplate: false,
            assignmentDefaults: assignmentDefaults ?? null,
          })
          .returning();

        await tx.insert(systemHealthChecks).values({
          systemId,
          configurationId: config.id,
          enabled,
          ...assignmentValueColumns(assignment.values),
          inheritedFields: assignment.inheritedFields,
          satelliteEnvironmentIds: satelliteEnvironmentIds ?? undefined,
        });

        await options?.inTransaction?.({ tx, id: config.id });
        return config;
      });
    } catch (error) {
      // The transaction rolled back, so no row owns the secrets we just
      // extracted; delete them so a failed create-and-assign never orphans them.
      await this.cleanupExtractedSecrets({
        id,
        config: configToStore,
        collectors: collectorsToStore,
      });
      throw error;
    }

    await notifyLinksChanged();
    return this.mapConfig(created);
  }

  /**
   * Flip the `enabled` flag on an existing `systemHealthChecks` row
   * without touching any of the other configuration (thresholds,
   * satellite assignment, notification policy). Returns `true` when a
   * row was updated, `false` when the assignment doesn't exist.
   *
   * Carved out so the automation actions `enable_assignment` /
   * `disable_assignment` don't have to round-trip through
   * `associateSystem` (which would otherwise wipe operator-managed
   * fields when invoked with a sparse partial).
   */
  async setAssignmentEnabled(
    systemId: string,
    configurationId: string,
    enabled: boolean,
    options?: WriteTransactionOptions,
  ): Promise<boolean> {
    // The write and whatever `inTransaction` records (the lifecycle outbox
    // event) commit or roll back together.
    return this.db.transaction(async (tx) => {
      const result = await tx
        .update(systemHealthChecks)
        .set({ enabled, updatedAt: new Date() })
        .where(
          and(
            eq(systemHealthChecks.systemId, systemId),
            eq(systemHealthChecks.configurationId, configurationId),
          ),
        )
        .returning({ systemId: systemHealthChecks.systemId });
      if (result.length === 0) return false;
      await options?.inTransaction?.({ tx });
      return true;
    });
  }

  async disassociateSystem(
    systemId: string,
    configurationId: string,
    options?: WriteTransactionOptions,
  ) {
    const applyUnassign = async () => {
      const assigned = await this.listSystemIdsByConfiguration([configurationId]);
      const systemIds = assigned.get(configurationId) ?? [];
      if (systemIds.includes(systemId)) {
        await announceLinksChange({
          id: configurationId,
          parentIds: systemIds.filter((id) => id !== systemId),
        });
      }
      await this.db.transaction(async (tx) => {
        await tx
          .delete(systemHealthChecks)
          .where(
            and(
              eq(systemHealthChecks.systemId, systemId),
              eq(systemHealthChecks.configurationId, configurationId),
            ),
          );
        await options?.inTransaction?.({ tx });
      });
    };
    // One unassign of a check at a time: two at once would each still see the
    // other's system, and neither would notice that no system is left.
    const lock = this.secrets?.advisoryLock;
    await (lock
      ? lock.withXactLock({
          key: healthcheckConfigLockKey(configurationId),
          fn: applyUnassign,
        })
      : applyUnassign());
    await notifyLinksChanged();
    // No run will clear this assignment's problems again.
    await deleteHealthCheckProblems({ match: { systemId, configurationId } });
  }

  /**
   * Get retention configuration for a health check assignment.
   */
  async getRetentionConfig(
    systemId: string,
    configurationId: string,
  ): Promise<{ retentionConfig: RetentionConfig | null }> {
    const row = await this.db
      .select({ retentionConfig: systemHealthChecks.retentionConfig })
      .from(systemHealthChecks)
      .where(
        and(
          eq(systemHealthChecks.systemId, systemId),
          eq(systemHealthChecks.configurationId, configurationId),
        ),
      )
      .then((rows) => rows[0]);

     
    return { retentionConfig: row?.retentionConfig ?? null };
  }

  /**
   * Update retention configuration for a health check assignment.
   */
  async updateRetentionConfig(
    systemId: string,
    configurationId: string,
    update: Partial<RetentionConfig> | null,
  ): Promise<void> {
    // A value is a per-system override; null returns the assignment to the
    // check's default retention (it inherits again).
    await this.db.transaction(async (tx) => {
      const [configuration] = await tx
        .select({ assignmentDefaults: healthCheckConfigurations.assignmentDefaults })
        .from(healthCheckConfigurations)
        .where(eq(healthCheckConfigurations.id, configurationId))
        .for("update");
      const [row] = await tx
        .select()
        .from(systemHealthChecks)
        .where(
          and(
            eq(systemHealthChecks.systemId, systemId),
            eq(systemHealthChecks.configurationId, configurationId),
          ),
        );
      if (!row) return;
      const existing = await readStoredAssignment(row);
      // The hierarchy is checked on the MERGED value: an update may name one of
      // the three periods only.
      const retentionConfig = update
        ? mergeRetentionUpdate({
            current: existing.values.retentionConfig,
            update,
          })
        : null;
      if (retentionConfig) assertRetentionOrder({ retentionConfig });
      const next = resolveRetentionWrite({
        existing,
        retentionConfig,
        defaults: readAssignmentDefaults(configuration?.assignmentDefaults),
      });
      await tx
        .update(systemHealthChecks)
        .set({
          retentionConfig: next.values.retentionConfig,
          inheritedFields: next.inheritedFields,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(systemHealthChecks.systemId, systemId),
            eq(systemHealthChecks.configurationId, configurationId),
          ),
        );
    });
  }

  /**
   * Remove all health check associations for a system.
   * Called when a system is deleted from the catalog. `inTransaction` gets the
   * checks that were assigned to it.
   */
  async removeAllSystemAssociations(
    systemId: string,
    options?: WriteTransactionOptions<{ configurationIds: string[] }>,
  ) {
    await this.db.transaction(async (tx) => {
      const removed = await tx
        .delete(systemHealthChecks)
        .where(eq(systemHealthChecks.systemId, systemId))
        .returning({ configurationId: systemHealthChecks.configurationId });
      await tx
        .delete(healthCheckAnnouncedStates)
        .where(eq(healthCheckAnnouncedStates.systemId, systemId));
      await tx
        .delete(healthCheckSystemEnvironments)
        .where(eq(healthCheckSystemEnvironments.systemId, systemId));
      await options?.inTransaction?.({
        tx,
        configurationIds: removed.map((row) => row.configurationId),
      });
    });
    await notifyLinksChanged();
  }

  async getSystemConfigurations(
    systemId: string,
  ): Promise<HealthCheckConfiguration[]> {
    const rows = await this.db
      .select({
        config: healthCheckConfigurations,
      })
      .from(systemHealthChecks)
      .innerJoin(
        healthCheckConfigurations,
        eq(systemHealthChecks.configurationId, healthCheckConfigurations.id),
      )
      .where(eq(systemHealthChecks.systemId, systemId));

    return Promise.all(rows.map((r) => this.mapConfig(r.config)));
  }

  /**
   * System-scoped configuration list for UI reads - REDACTED, like
   * `getConfigurationsRedacted`. Any `x-secret` field is stripped before the
   * config leaves the backend.
   */
  async getSystemConfigurationsRedacted(
    systemId: string,
  ): Promise<HealthCheckConfiguration[]> {
    const configurations = await this.getSystemConfigurations(systemId);
    return configurations.map((c) => configurationForApi(this.redactConfiguration(c)));
  }

  /**
   * Get system associations with their threshold configurations.
   */
  async getSystemAssociations(
    systemId: string,
    executor: Db | Tx = this.db,
  ) {
    const rows = await executor
      .select({
        configurationId: systemHealthChecks.configurationId,
        configName: healthCheckConfigurations.name,
        enabled: systemHealthChecks.enabled,
        stateThresholds: systemHealthChecks.stateThresholds,
        satelliteIds: systemHealthChecks.satelliteIds,
        satelliteEnvironmentIds: systemHealthChecks.satelliteEnvironmentIds,
        environmentIds: systemHealthChecks.environmentIds,
        includeLocal: systemHealthChecks.includeLocal,
        notificationPolicy: systemHealthChecks.notificationPolicy,
        recoverySeconds: systemHealthChecks.recoverySeconds,
        retentionConfig: systemHealthChecks.retentionConfig,
        inheritedFields: systemHealthChecks.inheritedFields,
      })
      .from(systemHealthChecks)
      .innerJoin(
        healthCheckConfigurations,
        eq(systemHealthChecks.configurationId, healthCheckConfigurations.id),
      )
      .where(eq(systemHealthChecks.systemId, systemId));

    // Migrate and extract thresholds for each association
    const results = [];
    for (const row of rows) {
      let thresholds: StateThresholds | undefined;
      if (row.stateThresholds) {
        thresholds = await stateThresholds.parse(row.stateThresholds);
      }
      results.push({
        configurationId: row.configurationId,
        configurationName: row.configName,
        enabled: row.enabled,
        stateThresholds: thresholds,
        satelliteIds: row.satelliteIds ?? undefined,
        satelliteEnvironmentIds: row.satelliteEnvironmentIds ?? undefined,
        // Preserve the null/[]/list distinction (null = all envs, [] = opt
        // out). Do NOT collapse null to undefined via `??`.
        environmentIds: row.environmentIds,
        includeLocal: row.includeLocal,
        notificationPolicy: row.notificationPolicy ?? undefined,
        recoverySeconds: row.recoverySeconds,
        retentionConfig: row.retentionConfig ?? null,
        inheritedFields: readInheritedFields(row.inheritedFields),
      });
    }
    return results;
  }

  /**
   * Configuration-centric inverse of {@link getSystemAssociations}: the
   * per-system assignment rows of ONE configuration. System NAMES are
   * resolved by the router via the catalog S2S client (they live in the
   * catalog plugin's storage); rows here carry ids only.
   */
  async getConfigurationAssignments(configurationId: string) {
    const rows = await this.db
      .select({
        systemId: systemHealthChecks.systemId,
        enabled: systemHealthChecks.enabled,
        stateThresholds: systemHealthChecks.stateThresholds,
        satelliteIds: systemHealthChecks.satelliteIds,
        satelliteEnvironmentIds: systemHealthChecks.satelliteEnvironmentIds,
        environmentIds: systemHealthChecks.environmentIds,
        includeLocal: systemHealthChecks.includeLocal,
        notificationPolicy: systemHealthChecks.notificationPolicy,
        recoverySeconds: systemHealthChecks.recoverySeconds,
        retentionConfig: systemHealthChecks.retentionConfig,
        inheritedFields: systemHealthChecks.inheritedFields,
      })
      .from(systemHealthChecks)
      .where(eq(systemHealthChecks.configurationId, configurationId));

    // Migrate and extract thresholds for each assignment (same treatment as
    // getSystemAssociations).
    const results = [];
    for (const row of rows) {
      let thresholds: StateThresholds | undefined;
      if (row.stateThresholds) {
        thresholds = await stateThresholds.parse(row.stateThresholds);
      }
      results.push({
        systemId: row.systemId,
        enabled: row.enabled,
        stateThresholds: thresholds,
        satelliteIds: row.satelliteIds ?? undefined,
        satelliteEnvironmentIds: row.satelliteEnvironmentIds ?? undefined,
        // Preserve the null/[]/list distinction (null = all envs, [] = opt
        // out). Do NOT collapse null to undefined via `??`.
        environmentIds: row.environmentIds,
        includeLocal: row.includeLocal,
        notificationPolicy: row.notificationPolicy ?? undefined,
        recoverySeconds: row.recoverySeconds,
        retentionConfig: row.retentionConfig ?? null,
        inheritedFields: readInheritedFields(row.inheritedFields),
      });
    }
    return results;
  }

  /**
   * The system ids a configuration is assigned to. Authorization helper for
   * the relaxed `getConfiguration` read (see assignment-access.ts) - kept as
   * a bare id select so the auth path never pays for the full assignment
   * rows.
   */
  /**
   * The systems each of these configurations is assigned to (ONE set-based
   * query): the `parentsOf` half of the team-access inheritance edge.
   * Unassigned configurations are absent from the map.
   */
  async listSystemIdsByConfiguration(
    configurationIds: string[],
  ): Promise<Map<string, string[]>> {
    const byConfiguration = new Map<string, string[]>();
    if (configurationIds.length === 0) return byConfiguration;
    const rows = await this.db
      .select({
        configurationId: systemHealthChecks.configurationId,
        systemId: systemHealthChecks.systemId,
      })
      .from(systemHealthChecks)
      .where(
        inArray(systemHealthChecks.configurationId, [
          ...new Set(configurationIds),
        ]),
      );
    for (const r of rows) {
      const list = byConfiguration.get(r.configurationId);
      if (list) list.push(r.systemId);
      else byConfiguration.set(r.configurationId, [r.systemId]);
    }
    return byConfiguration;
  }

  /**
   * The environment selector (`environmentIds`, `null` = every environment the
   * system belongs to) of each ENABLED assignment of a running (not paused)
   * configuration, per system, in ONE set-based query. A system absent from
   * the map has no `health` entity: this is the same existence gate the
   * entity's `read` applies (`getSystemHealthStatus` with no enabled,
   * unpaused checks). Used by the automation outcomes' `instancesFor`.
   */
  async listEnabledAssignmentEnvironments(
    systemIds: ReadonlyArray<string>,
  ): Promise<Map<string, Array<string[] | null>>> {
    const bySystem = new Map<string, Array<string[] | null>>();
    if (systemIds.length === 0) return bySystem;
    const rows = await this.db
      .select({
        systemId: systemHealthChecks.systemId,
        environmentIds: systemHealthChecks.environmentIds,
      })
      .from(systemHealthChecks)
      .innerJoin(
        healthCheckConfigurations,
        eq(systemHealthChecks.configurationId, healthCheckConfigurations.id),
      )
      .where(
        and(
          inArray(systemHealthChecks.systemId, [...new Set(systemIds)]),
          eq(systemHealthChecks.enabled, true),
          eq(healthCheckConfigurations.paused, false),
        ),
      );
    for (const r of rows) {
      const selector = r.environmentIds ?? null;
      const list = bySystem.get(r.systemId);
      if (list) list.push(selector);
      else bySystem.set(r.systemId, [selector]);
    }
    return bySystem;
  }

  /**
   * The configurations assigned to each of these systems (ONE set-based
   * query): the `childrenOf` half of the team-access inheritance edge. Systems
   * with no assignment are absent from the map.
   */
  async listConfigurationIdsBySystems(
    systemIds: string[],
  ): Promise<Map<string, string[]>> {
    const bySystem = new Map<string, string[]>();
    if (systemIds.length === 0) return bySystem;
    const rows = await this.db
      .select({
        systemId: systemHealthChecks.systemId,
        configurationId: systemHealthChecks.configurationId,
      })
      .from(systemHealthChecks)
      .where(inArray(systemHealthChecks.systemId, [...new Set(systemIds)]));
    for (const r of rows) {
      const list = bySystem.get(r.systemId);
      if (list) list.push(r.configurationId);
      else bySystem.set(r.systemId, [r.configurationId]);
    }
    return bySystem;
  }

  async getAssignedSystemIds(configurationId: string): Promise<string[]> {
    const rows = await this.db
      .select({ systemId: systemHealthChecks.systemId })
      .from(systemHealthChecks)
      .where(eq(systemHealthChecks.configurationId, configurationId));
    return rows.map((row) => row.systemId);
  }

  /**
   * Count of health-check assignments for each of `systemIds`, keyed by
   * systemId. ONE grouped query (no per-system fan-out) so the catalog manager
   * can badge the whole visible list without an N+1 of {@link
   * getSystemAssociations} - each of those held a pooled connection and
   * contended with the run executor. Every requested system appears in the
   * result (`0` when it has no `system_health_checks` rows, since the grouped
   * query only returns systems that have at least one); the RPC's `record`
   * gating then drops any keys the caller may not read.
   */
  async getBulkAssignedHealthCheckCounts(
    systemIds: string[],
  ): Promise<Record<string, number>> {
    // Seed 0 for every requested system so those with no assignments still
    // report a count (GROUP BY omits systems with zero rows).
    const counts: Record<string, number> = {};
    for (const id of systemIds) counts[id] = 0;

    if (systemIds.length === 0) return counts;

    const rows = await this.db
      .select({
        systemId: systemHealthChecks.systemId,
        assignmentCount: count(),
      })
      .from(systemHealthChecks)
      .where(inArray(systemHealthChecks.systemId, systemIds))
      .groupBy(systemHealthChecks.systemId);

    for (const row of rows) counts[row.systemId] = row.assignmentCount;
    return counts;
  }

  /**
   * List the IDs of every system an ENABLED assignment of `configurationId`
   * targets. Used by the pause/resume RPC handlers to know which systems'
   * rollup `health` entity must be recomputed when a configuration's `paused`
   * flag flips (because `getSystemHealthStatus` excludes paused configs, the
   * recomputed rollup may transition healthy → degraded or vice-versa, and
   * that transition drives downstream SLO downtime open/close).
   *
   * Only ENABLED assignments are returned: a disabled assignment never
   * contributed to system health, so flipping `paused` on its config has no
   * effect on that system's aggregate.
   */
  async getSystemIdsForConfiguration(
    configurationId: string,
  ): Promise<string[]> {
    const rows = await this.db
      .select({ systemId: systemHealthChecks.systemId })
      .from(systemHealthChecks)
      .where(
        and(
          eq(systemHealthChecks.configurationId, configurationId),
          eq(systemHealthChecks.enabled, true),
        ),
      );
    return rows.map((r) => r.systemId);
  }

  /**
   * Resolve the fully-defaulted notification policy for a single
   * (system, configuration) association. Resolution order:
   *
   *   1. Per-assignment override (`systemHealthChecks.notificationPolicy`)
   *      when non-null. Stored as a full policy; missing keys defaulted
   *      via zod parse.
   *   2. Platform-wide defaults via `notificationDefaultsSettings`.
   *   3. Compile-time `DEFAULT_NOTIFICATION_POLICY`.
   *
   * The all-or-nothing semantic is intentional: assignment rows are
   * either fully-overridden or fully-inherited from the platform.
   * Operators can revert an override by setting the row's policy to
   * `null`, which is the "Use platform defaults" action in the UI.
   */
  async getAssignmentNotificationPolicy({
    systemId,
    configurationId,
  }: {
    systemId: string;
    configurationId: string;
  }): Promise<NotificationPolicy> {
    const [row] = await this.db
      .select({
        notificationPolicy: systemHealthChecks.notificationPolicy,
      })
      .from(systemHealthChecks)
      .where(
        and(
          eq(systemHealthChecks.systemId, systemId),
          eq(systemHealthChecks.configurationId, configurationId),
        ),
      )
      .limit(1);

    // No assignment row → use platform defaults (the only sensible
    // value for a configuration nothing has explicitly touched).
    if (!row || row.notificationPolicy === null) {
      return this.getPlatformNotificationDefaults();
    }
    return NotificationPolicySchema.parse(row.notificationPolicy);
  }

  /**
   * Get the evaluated health status for a system based on configured thresholds.
   * Aggregates status from all health check configurations for this system.
   *
   * Environment dimension (Phase 3b, §7.4.2):
   *  - `environmentId` OMITTED (or `undefined`) ⇒ the **system rollup**: all
   *    runs for the system, grouped by `environment_id` per association and
   *    evaluated per-env, then worst-wins ACROSS environments within each
   *    association (unhealthy > degraded > healthy). This is stable regardless
   *    of env insertion order or multi-pod racing; flattening envs into one
   *    list feeds interleaved statuses to the consecutive evaluator and breaks
   *    the streak on the first interleaving env (masking / flapping). For an
   *    assignment with a single env (or env-less only) this reduces to the
   *    pre-existing flat-window behavior.
   *  - `environmentId` a STRING ⇒ the per-environment slice: only runs whose
   *    `environment_id` equals that id.
   *  - `environmentId` `null` ⇒ the ENV-LESS slice: only runs with
   *    `environment_id IS NULL` (the opt-out / no-membership case).
   *
   * The env filter narrows ONLY the per-check run window; the set of enabled
   * associations (and thus `checkStatuses.length`, the existence gate) is the
   * same across views, so a per-env view and the rollup agree on totalChecks.
   */
  async getSystemHealthStatus(
    systemId: string,
    environmentId?: string | null,
  ): Promise<SystemHealthStatusResponse> {
    // §perf: batch the 1 (associations) + N (per-check run window) reads
    // into ONE scoped transaction so the whole read fan-out pays a single
    // BEGIN/SET LOCAL/COMMIT and holds one connection, instead of 1+N
    // standalone scoped queries each checking a connection out. Pure
    // evaluation runs inside too (it issues no DB). See withScopedTransaction.
    const checkStatuses = await withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        // Get all associations for this system with their thresholds and config names
        const associations = await tx
          .select({
            configurationId: systemHealthChecks.configurationId,
            stateThresholds: systemHealthChecks.stateThresholds,
            configName: healthCheckConfigurations.name,
            strategyId: healthCheckConfigurations.strategyId,
            enabled: systemHealthChecks.enabled,
            // The per-assignment environment selector. Drives the rollup's
            // effective-slice filter below so a per-env slice whose environment
            // was DISABLED for this assignment (removed from `environmentIds`)
            // stops dragging the aggregate the instant it is disabled - instead
            // of lingering until its stale runs age out of the bounded window.
            environmentIds: systemHealthChecks.environmentIds,
            // The SOURCE half of the fan-out. Runs are sliced by (environment,
            // source), so these decide which satellites' (and the core's) run
            // streams still contribute - exactly as `environmentIds` does for
            // environments.
            satelliteIds: systemHealthChecks.satelliteIds,
            satelliteEnvironmentIds: systemHealthChecks.satelliteEnvironmentIds,
            includeLocal: systemHealthChecks.includeLocal,
          })
          .from(systemHealthChecks)
          .innerJoin(
            healthCheckConfigurations,
            eq(
              systemHealthChecks.configurationId,
              healthCheckConfigurations.id,
            ),
          )
          .where(
            and(
              eq(systemHealthChecks.systemId, systemId),
              eq(systemHealthChecks.enabled, true),
              // A paused configuration contributes no signal to the system's
              // health: its execution is skipped (see queue-executor pause gate)
              // and its historical runs MUST NOT keep the aggregate degraded
              // while it is paused. Excluding it here makes the rollup reflect
              // only the actively-running checks, so pausing the sole failing
              // check clears the system's status and downstream SLO downtime.
              eq(healthCheckConfigurations.paused, false),
            ),
          );

        if (associations.length === 0) return [];

        // For each association, get recent runs and evaluate status
        const out: SystemCheckStatus[] = [];
        const environmentsBySystem = await readSystemEnvironments({ db: tx, systemIds: [systemId] });
        const systemEnvironmentIds = environmentsBySystem.get(systemId);

        // Environment filter for the per-check run window. `undefined` (rollup)
        // adds no predicate; `null` filters to the env-less slice; a string
        // filters to that environment. `health_check_runs_slice_recent_idx`
        // (system_id, configuration_id, environment_id, timestamp) serves the
        // env-scoped ORDER BY timestamp DESC LIMIT read as an index range scan.
        //
        // For the rollup, we deliberately do NOT apply a single envFilter to one
        // flat run list — see the per-association branch below for why.
        const envFilter =
          environmentId === undefined
            ? undefined
            : environmentId === null
              ? isNull(healthCheckRuns.environmentId)
              : eq(healthCheckRuns.environmentId, environmentId);

        for (const assoc of associations) {
          // Extract and migrate thresholds from versioned config
          const thresholds = await this.effectiveThresholds(assoc);

          // Can be `unknown`: a check whose slices produced no runs.
          let status: SystemHealthStatus;
          let runsConsidered: number;
          let lastRunAt: Date | undefined;
          // Fan-out accounting for the honest "X of Y checks failing" denominator:
          // how many (environment, source) slices this check currently spans, and
          // how many are non-healthy. A check that neither fans out nor uses
          // satellites is one slice.
          let sliceCount = 1;
          let failingSliceCount = 0;
          // The per-slice breakdown, so the system page can name the failing
          // location rather than showing one combined verdict.
          const slices: SystemCheckSliceStatus[] = [];

          {
            // Evaluate the threshold window PER SLICE - one (environment, source)
            // pair - then take worst-wins ACROSS slices. Flattening a check's runs
            // into one list feeds interleaved statuses to
            // `evaluateConsecutive` (the default mode): the streak breaks on the
            // first interleaving slice, so the evaluator collapses to whatever
            // single slice's status the most recent run landed on - and when no
            // streak survives long enough to meet a threshold, evaluation falls
            // through to its healthy default. That masks any permanently-failing
            // sibling slice ("the healthy one wins"), and flaps
            // healthy<->degraded whenever insertion order drifts across ticks.
            //
            // BOTH dimensions must key the slice. Environments were handled here
            // first (see the regression test `rollup — worst-wins across
            // environments within an association`); the SOURCE dimension was not,
            // and produced the same masking: a system whose local check passed
            // while its satellite check failed every time read HEALTHY, because
            // both sources' runs interleaved inside one environment slice. The
            // rule is one stream per (environment, source).
            //
            // Each slice is windowed SEPARATELY (its own LIMIT), not via
            // one shared LIMIT across the mixed pool. A shared window silently
            // truncates a check that fans out widely: with S slices each sees
            // only 1/S of its own runs, so a small
            // consecutive threshold can miss a genuine per-slice streak once S
            // grows. Per-slice windows give every stream its full evaluation depth
            // regardless of how many siblings it has.
            const distinctSliceRows = await tx
              .selectDistinct({
                environmentId: healthCheckRuns.environmentId,
                sourceId: healthCheckRuns.sourceId,
              })
              .from(healthCheckRuns)
              .where(
                and(
                  eq(healthCheckRuns.systemId, systemId),
                  eq(healthCheckRuns.configurationId, assoc.configurationId),
                  ...(envFilter ? [envFilter] : []),
                ),
              );

            // Keep only slices that are still EFFECTIVE for this assignment: a
            // concrete environment removed from `environmentIds` (the reported
            // "disable env for assignment" bug), one the system itself has left
            // (`systemEnvironmentIds`), the stale env-less slice of a
            // check that now fans out, and the runs of a DE-ASSIGNED satellite,
            // are all dropped. Without this their last unhealthy runs keep
            // dragging the rollup via worst-wins, because no health-change event
            // fires for a slice that stopped producing runs, so the event-driven
            // rollup consumer never recomputes it away. Every input is durable
            // Postgres state (the assignment's selectors), so this is catalog-free
            // and returns the same answer on every pod.
            const effectiveSlices = selectEffectiveRunSlices({
              environmentIds: assoc.environmentIds,
              includeLocal: assoc.includeLocal,
              satelliteIds: assoc.satelliteIds,
              satelliteEnvironmentIds: assoc.satelliteEnvironmentIds,
              presentSlices: distinctSliceRows.map((r) => ({
                environmentId: r.environmentId ?? null,
                sourceId: r.sourceId ?? null,
              })),
              systemEnvironmentIds,
              // A pinned environment (the per-environment view) is the user's
              // explicit choice, so it is not re-derived - but its sources are
              // still split apart, or the masking bug simply reappears inside
              // that one environment's view.
              ...(environmentId === undefined
                ? {}
                : { environmentScope: environmentId }),
            });

            // Start from "no signal", NOT from healthy: a check whose slices
            // have produced no runs has measured nothing, and inventing health
            // for it is what made a misconfigured check read green everywhere.
            status = "unknown";
            runsConsidered = 0;
            lastRunAt = undefined;
            // A check with runs across N effective slices fans out to N; before it
            // has ever run (no slice at all) it is still one logical slice.
            sliceCount = Math.max(effectiveSlices.length, 1);
            failingSliceCount = 0;
            for (const slice of effectiveSlices) {
              const sliceRuns = await tx
                .select({
                  status: healthCheckRuns.status,
                  timestamp: healthCheckRuns.timestamp,
                  sourceLabel: healthCheckRuns.sourceLabel,
                })
                .from(healthCheckRuns)
                .where(
                  and(
                    eq(healthCheckRuns.systemId, systemId),
                    eq(healthCheckRuns.configurationId, assoc.configurationId),
                    slice.environmentId === null
                      ? isNull(healthCheckRuns.environmentId)
                      : eq(healthCheckRuns.environmentId, slice.environmentId),
                    slice.sourceId === null
                      ? isNull(healthCheckRuns.sourceId)
                      : eq(healthCheckRuns.sourceId, slice.sourceId),
                  ),
                )
                .orderBy(desc(healthCheckRuns.timestamp))
                // As many as the thresholds need: a count the read cut off
                // could never be reached.
                .limit(evaluatedRunCount({ thresholds }));

              runsConsidered += sliceRuns.length;
              const newest = sliceRuns[0]?.timestamp;
              if (newest && (!lastRunAt || newest > lastRunAt))
                lastRunAt = newest;
              // A slice always has runs (it was derived from them), but an empty
              // one must contribute nothing rather than invent health.
              const sliceStatus: SystemHealthStatus =
                sliceRuns.length === 0
                  ? "unknown"
                  : evaluateHealthStatus({ runs: sliceRuns, thresholds });

              const sourceLabel = sliceRuns[0]?.sourceLabel;
              slices.push({
                environmentId: slice.environmentId,
                sourceId: slice.sourceId,
                ...(sourceLabel ? { sourceLabel } : {}),
                status: sliceStatus,
                runsConsidered: sliceRuns.length,
                ...(newest ? { lastRunAt: newest } : {}),
              });

              // Count EVERY failing slice (don't break early): the failing count
              // feeds the dashboard numerator, so all of them must tally.
              // `unknown` is not a failure - it is the absence of a measurement.
              if (sliceStatus !== "healthy" && sliceStatus !== "unknown") {
                failingSliceCount++;
              }
              if (sliceRuns.length === 0) continue;
              if (sliceStatus === "unhealthy") {
                status = "unhealthy";
              } else if (sliceStatus === "degraded" && status !== "unhealthy") {
                status = "degraded";
              } else if (status === "unknown") {
                status = "healthy";
              }
            }
          }

          out.push({
            configurationId: assoc.configurationId,
            configurationName: assoc.configName,
            status,
            runsConsidered,
            lastRunAt,
            sliceCount,
            failingSliceCount,
            slices,
          });
        }
        return out;
      },
    });

    // Aggregate status: worst status wins (unhealthy > degraded > healthy),
    // starting from `unknown` so a system with NO checks - or whose checks have
    // never run - reports "not measured" instead of claiming health it has no
    // evidence for. A check that DID report keeps deciding the outcome, so a
    // system with one healthy check and one never-run check still reads healthy:
    // it has positive evidence, and the unmeasured check is visible on the
    // system's own page rather than dragging the whole system to unknown.
    let aggregateStatus: SystemHealthStatus = "unknown";
    for (const cs of checkStatuses) {
      if (cs.status === "unhealthy") {
        aggregateStatus = "unhealthy";
        break; // Can't get worse
      }
      if (cs.status === "degraded") {
        aggregateStatus = "degraded";
        // Don't break - keep looking for unhealthy
      } else if (cs.status === "healthy" && aggregateStatus === "unknown") {
        aggregateStatus = "healthy";
      }
    }

    return {
      status: aggregateStatus,
      evaluatedAt: new Date(),
      checkStatuses,
    };
  }

  /**
   * Global problem scan across EVERY system that has at least one enabled
   * health-check association. Returns the evaluated status keyed by systemId,
   * containing ONLY systems that are currently degraded or unhealthy (healthy
   * systems are omitted). This is the read source for the AI system-signals
   * contributor: it must answer the same on every pod, so it derives entirely
   * from the durable `health_check_runs` / `system_health_checks` tables via
   * the same per-system evaluator the dashboard uses - no per-caller systemId
   * list and no process-local state.
   */
  async getAllUnhealthySystemStatuses(): Promise<HealthcheckSignalStatuses> {
    const systemIds = await this.getUnhealthyCandidateSystemIds();
    const result: HealthcheckSignalStatuses = {};
    await Promise.all(
      systemIds.map(async (systemId) => {
        const status = await this.getSystemHealthStatus(systemId);
        if (status.status === "healthy") return; // problems only
        result[systemId] = status;
      }),
    );
    return result;
  }

  /**
   * The candidate set for a global problem scan: distinct systemIds that have at
   * least one ENABLED check association. `getSystemHealthStatus` already
   * short-circuits to healthy for systems with no enabled associations, so this
   * is the complete set of systems that could be degraded/unhealthy. Split out
   * so callers can route the per-system status reads through the SHARED CACHE
   * (`HealthCheckCache.readBulk`) instead of the uncached N+1 that
   * {@link getAllUnhealthySystemStatuses} runs. Derives only from the durable
   * `system_health_checks` table, so it answers identically on every pod.
   */
  async getUnhealthyCandidateSystemIds(): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ systemId: systemHealthChecks.systemId })
      .from(systemHealthChecks)
      .where(eq(systemHealthChecks.enabled, true));
    return rows.map((r) => r.systemId);
  }

  /**
   * Live health-state snapshot for a single system (Wave-2 sensing
   * contract). When `configurationId` is given, status reflects that
   * one check; otherwise it is the aggregate. `inStatusSince` /
   * `inStatusForMs` come from the state-transitions table, latency from
   * the newest run, windowed metrics from hourly aggregates, and
   * `inMaintenance` from the maintenance plugin (suppression-agnostic,
   * fail-open). `now` is threaded so bulk reads share one timestamp.
   */
  async getHealthState({
    systemId,
    configurationId,
    environmentId,
    maintenanceClient,
    logger,
    transitionWindowMinutes,
    now,
  }: {
    systemId: string;
    configurationId?: string;
    /**
     * Environment to scope the snapshot to (Phase 3b). `undefined` = the
     * system rollup; `null` = the env-less slice; a string = that env. Threads
     * into both the status resolver and every durable read in
     * `computeHealthState`.
     */
    environmentId?: string | null;
    maintenanceClient?: MaintenanceClient;
    logger?: Logger;
    transitionWindowMinutes?: number;
    now?: Date;
  }): Promise<HealthState> {
    return computeHealthState({
      db: this.db,
      systemId,
      configurationId,
      environmentId,
      maintenanceClient,
      logger,
      transitionWindowMinutes,
      now,
      resolveStatus: async () => {
        const overview = await this.getSystemHealthStatus(
          systemId,
          environmentId,
        );
        if (!configurationId) return overview.status;
        const check = overview.checkStatuses.find(
          (c) => c.configurationId === configurationId,
        );
        // Unknown check id -> treat as healthy (no signal), mirroring
        // the "no checks configured" default.
        return check?.status ?? "healthy";
      },
    });
  }

  /**
   * Bulk variant of {@link getHealthState}. Resolves every id in parallel
   * against a single shared `now` so durations are consistent across the
   * batch. Avoids N+1 from dashboards and multi-system automation rules.
   *
   * Environment-aware (Phase 3b, §7.4.4): an id may be the bare `"<systemId>"`
   * (the system rollup) OR the env-qualified `"<systemId>::<environmentId>"`
   * (a per-environment view). Each id is parsed via {@link parseHealthEntityId}
   * and resolved against the right env slice, and the result is keyed by the
   * ORIGINAL id string. So scope enrichment that reads
   * `health.systems["<systemId>::<environmentId>"]` gets the per-env snapshot
   * and `health.systems["<systemId>"]` gets the rollup, with no caller change.
   */
  async getBulkHealthState({
    systemIds,
    maintenanceClient,
    logger,
    transitionWindowMinutes,
    now = new Date(),
  }: {
    /** Health entity ids — bare systemId (rollup) or `systemId::environmentId`. */
    systemIds: string[];
    maintenanceClient?: MaintenanceClient;
    logger?: Logger;
    transitionWindowMinutes?: number;
    now?: Date;
  }): Promise<Record<string, HealthState>> {
    const entries = await Promise.all(
      systemIds.map(async (id) => {
        const { systemId, environmentId } = parseHealthEntityId(id);
        return [
          id,
          await this.getHealthState({
            systemId,
            // A bare `<systemId>` id is the ROLLUP and must read ALL runs
            // (`undefined`), NOT the env-less slice (`null`, i.e.
            // `env_id IS NULL`). `parseHealthEntityId` returns `null` for a
            // bare id; map it to `undefined` here. `null` stays reserved for
            // an explicit env-less read.
            environmentId: environmentId === null ? undefined : environmentId,
            maintenanceClient,
            logger,
            transitionWindowMinutes,
            now,
          }),
        ] as const;
      }),
    );
    return Object.fromEntries(entries);
  }

  /** Whether the system belongs to an environment, as far as is known. */
  async hasEnvironments(systemId: string): Promise<boolean> {
    const known = await readSystemEnvironments({ db: this.db, systemIds: [systemId] });
    return (known.get(systemId)?.length ?? 0) > 0;
  }

  /**
   * The thresholds an assignment is judged by. Without its own, the default of
   * its check type counts: one failure means something else for a job that
   * reports once a night than for a probe that runs every minute.
   */
  private async effectiveThresholds({
    stateThresholds: stored,
    strategyId,
  }: {
    stateThresholds: VersionedStateThresholds | null;
    strategyId: string;
  }): Promise<StateThresholds> {
    return resolveStateThresholds({
      stored: stored ? await stateThresholds.parse(stored) : undefined,
      strategyDefault:
        this.registry.getStrategy(strategyId)?.defaultStateThresholds,
    });
  }

  /**
   * The environments each system currently has runs for, one query for all of
   * them (the env-less slice is excluded: it is folded into the rollup and is
   * never a real environment id). A system without any is not in the map. Used
   * by the status cache's `readMatrix` to know which per-environment slices to
   * read; each slice then comes from the per-env cache the badge path warms.
   */
  async getEnvironmentIdsBySystem(systemIds: string[]): Promise<Map<string, string[]>> {
    const bySystem = new Map<string, string[]>();
    if (systemIds.length === 0) return bySystem;
    const known = await readSystemEnvironments({ db: this.db, systemIds });
    const rows = await this.db
      .selectDistinct({
        systemId: healthCheckRuns.systemId,
        environmentId: healthCheckRuns.environmentId,
      })
      .from(healthCheckRuns)
      .where(
        and(
          inArray(healthCheckRuns.systemId, systemIds),
          isNotNull(healthCheckRuns.environmentId),
        ),
      );
    for (const { systemId, environmentId } of rows) {
      if (environmentId === null) continue;
      // An environment the system has left keeps its stored runs, not a status.
      if (known.get(systemId)?.includes(environmentId) === false) continue;
      const listed = bySystem.get(systemId);
      if (listed) listed.push(environmentId);
      else bySystem.set(systemId, [environmentId]);
    }
    return bySystem;
  }

  /**
   * Get comprehensive health overview for a system.
   * Returns all health checks with their last 25 runs for sparkline visualization.
   */
  async getSystemHealthOverview(systemId: string) {
    // §perf: batch the 1 (associations) + N·(2+E) (per-check recentRuns +
    // grouped last-healthy + per-env slice) reads into ONE scoped transaction
    // so the whole read fan-out pays a single BEGIN/SET LOCAL/COMMIT and holds
    // one connection, instead of 1+N·(2+E) standalone scoped queries each
    // checking a connection out. Only pure CPU (stateThresholds.parse,
    // evaluateHealthStatus, selectEffectiveEnvKeys) sits between the queries —
    // no DB-external await — so wrapping is safe. This mirrors the sibling
    // getSystemHealthStatus above. See withScopedTransaction.
    const checks = await withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        // Get all associations with config details
        const associations = await tx
          .select({
            configurationId: systemHealthChecks.configurationId,
            configName: healthCheckConfigurations.name,
            strategyId: healthCheckConfigurations.strategyId,
            intervalSeconds: healthCheckConfigurations.intervalSeconds,
            enabled: systemHealthChecks.enabled,
            paused: healthCheckConfigurations.paused,
            stateThresholds: systemHealthChecks.stateThresholds,
            // The per-assignment environment selector, surfaced so the check-level
            // rollup status here excludes slices whose env was disabled for this
            // assignment, and so the response can carry it to the frontend orphan
            // detection (a disabled-for-assignment env is tucked under "Old checks"
            // even though it is still part of the system's membership).
            environmentIds: systemHealthChecks.environmentIds,
            // The SOURCE half of the fan-out: which satellites (and whether the
            // core) still run this check, so a de-assigned satellite's slice can
            // be marked orphaned rather than left dragging the rollup.
            satelliteIds: systemHealthChecks.satelliteIds,
            satelliteEnvironmentIds: systemHealthChecks.satelliteEnvironmentIds,
            includeLocal: systemHealthChecks.includeLocal,
          })
          .from(systemHealthChecks)
          .innerJoin(
            healthCheckConfigurations,
            eq(
              systemHealthChecks.configurationId,
              healthCheckConfigurations.id,
            ),
          )
          .where(eq(systemHealthChecks.systemId, systemId));

        const checks = [];
        const sparklineLimit = 25;
        const environmentsBySystem = await readSystemEnvironments({ db: tx, systemIds: [systemId] });
        const systemEnvironmentIds = environmentsBySystem.get(systemId);

        for (const assoc of associations) {
          // Get last 25 runs for sparkline (newest first, then reverse for chronological display)
          const runs = await tx
            .select({
              id: healthCheckRuns.id,
              status: healthCheckRuns.status,
              timestamp: healthCheckRuns.timestamp,
              environmentId: healthCheckRuns.environmentId,
              sourceId: healthCheckRuns.sourceId,
            })
            .from(healthCheckRuns)
            .where(
              and(
                eq(healthCheckRuns.systemId, systemId),
                eq(healthCheckRuns.configurationId, assoc.configurationId),
              ),
            )
            .orderBy(desc(healthCheckRuns.timestamp))
            .limit(sparklineLimit);

          // Reverse to chronological order (oldest first) for sparkline display
          const chronologicalRuns = runs.toReversed();

          // Migrate and extract thresholds
          const thresholds = assoc.stateThresholds
            ? await stateThresholds.parse(assoc.stateThresholds)
            : undefined;
          const evaluated = await this.effectiveThresholds(assoc);

          // Most recent HEALTHY run per slice, computed OUTSIDE the bounded
          // sparkline window so "last successful run" stays correct even when a
          // check has been failing for far longer than the last 25 runs. One
          // grouped aggregate query per check (env-less and local = `null`).
          // `health_check_runs_slice_recent_idx` (system_id, configuration_id,
          // environment_id, timestamp) makes this a cheap max-per-group scan.
          const lastHealthyRows = await tx
            .select({
              environmentId: healthCheckRuns.environmentId,
              sourceId: healthCheckRuns.sourceId,
              lastSuccessAt: max(healthCheckRuns.timestamp),
            })
            .from(healthCheckRuns)
            .where(
              and(
                eq(healthCheckRuns.systemId, systemId),
                eq(healthCheckRuns.configurationId, assoc.configurationId),
                eq(healthCheckRuns.status, "healthy"),
              ),
            )
            .groupBy(healthCheckRuns.environmentId, healthCheckRuns.sourceId);
          const lastHealthyBySlice = new Map<string, Date>();
          let checkLastSuccessfulRunAt: Date | undefined;
          for (const row of lastHealthyRows) {
            if (!row.lastSuccessAt) continue;
            lastHealthyBySlice.set(runSliceKeyOf(row), row.lastSuccessAt);
            if (
              !checkLastSuccessfulRunAt ||
              row.lastSuccessAt > checkLastSuccessfulRunAt
            ) {
              checkLastSuccessfulRunAt = row.lastSuccessAt;
            }
          }

          // Every SLICE - one (environment, source) pair - with stored runs, not
          // only those among the newest runs above: a check that fans out widely
          // has more slices than the sparkline has runs. Each slice is evaluated
          // on its own run window, then worst-wins across slices. This is the same
          // derivation `getSystemHealthStatus(systemId)` uses for the rollup; see
          // that method for the rationale.
          const perEnvironment: {
            environmentId: string | null;
            sourceId: string | null;
            sourceLabel?: string;
            sourceOrphaned?: boolean;
            status: HealthCheckStatus;
            lastSuccessfulRunAt?: Date;
            recentRuns: {
              id: string;
              status: HealthCheckStatus;
              timestamp: Date;
            }[];
          }[] = [];

          // Newest result first.
          const sliceRows = await tx
            .select({
              environmentId: healthCheckRuns.environmentId,
              sourceId: healthCheckRuns.sourceId,
              newest: max(healthCheckRuns.timestamp),
            })
            .from(healthCheckRuns)
            .where(
              and(
                eq(healthCheckRuns.systemId, systemId),
                eq(healthCheckRuns.configurationId, assoc.configurationId),
              ),
            )
            .groupBy(healthCheckRuns.environmentId, healthCheckRuns.sourceId)
            .orderBy(desc(max(healthCheckRuns.timestamp)));
          const sliceKeys: RunSliceKey[] = sliceRows.map(
            ({ environmentId, sourceId }) => ({ environmentId, sourceId }),
          );
          // If no runs at all, surface a single env-less local entry so UI can
          // render an empty row rather than nothing.
          if (sliceKeys.length === 0)
            sliceKeys.push({ environmentId: null, sourceId: null });

          // The slices that currently CONTRIBUTE to this check's rollup status: a
          // concrete env removed from `environmentIds` (disabled for the
          // assignment) or left by the system, the stale env-less slice of a check that now fans out,
          // and a de-assigned satellite's slice are all excluded, mirroring
          // `getSystemHealthStatus`. The orphaned slices are still emitted in
          // `perEnvironment` (the frontend tucks them under "Old checks"); they
          // just no longer drag the check-level worst-wins `status`.
          const effectiveKeys = new Set(
            selectEffectiveRunSlices({
              environmentIds: assoc.environmentIds,
              includeLocal: assoc.includeLocal,
              satelliteIds: assoc.satelliteIds,
              satelliteEnvironmentIds: assoc.satelliteEnvironmentIds,
              presentSlices: sliceKeys,
              systemEnvironmentIds,
            }).map((slice) => runSliceKeyOf(slice)),
          );

          let aggregateStatus: HealthCheckStatus = "healthy";
          for (const slice of sliceKeys) {
            const envRuns = await tx
              .select({
                id: healthCheckRuns.id,
                status: healthCheckRuns.status,
                timestamp: healthCheckRuns.timestamp,
                sourceLabel: healthCheckRuns.sourceLabel,
              })
              .from(healthCheckRuns)
              .where(
                and(
                  eq(healthCheckRuns.systemId, systemId),
                  eq(healthCheckRuns.configurationId, assoc.configurationId),
                  slice.environmentId === null
                    ? isNull(healthCheckRuns.environmentId)
                    : eq(healthCheckRuns.environmentId, slice.environmentId),
                  slice.sourceId === null
                    ? isNull(healthCheckRuns.sourceId)
                    : eq(healthCheckRuns.sourceId, slice.sourceId),
                ),
              )
              .orderBy(desc(healthCheckRuns.timestamp))
              .limit(evaluatedRunCount({ thresholds: evaluated }));

            const envStatus = evaluateHealthStatus({
              runs: envRuns,
              thresholds: evaluated,
            });
            // Worst-wins across EFFECTIVE slices (unhealthy > degraded > healthy).
            // An orphaned slice's status is still reported per-slice but must not
            // move the aggregate.
            if (effectiveKeys.has(runSliceKeyOf(slice))) {
              if (envStatus === "unhealthy") {
                aggregateStatus = "unhealthy";
              } else if (
                envStatus === "degraded" &&
                aggregateStatus === "healthy"
              ) {
                aggregateStatus = "degraded";
              }
            }

            const sourceLabel = envRuns[0]?.sourceLabel;
            perEnvironment.push({
              environmentId: slice.environmentId,
              sourceId: slice.sourceId,
              ...(sourceLabel ? { sourceLabel } : {}),
              // The frontend classifies orphaned ENVIRONMENTS itself (it knows
              // system membership and the env selector) but has no view of the
              // satellite selectors, so the source verdict is resolved here.
              ...(isSourceSliceEffective({
                sourceId: slice.sourceId,
                includeLocal: assoc.includeLocal,
                satelliteIds: assoc.satelliteIds,
              })
                ? {}
                : { sourceOrphaned: true }),
              status: envStatus,
              lastSuccessfulRunAt: lastHealthyBySlice.get(runSliceKeyOf(slice)),
              recentRuns: envRuns.slice(0, sparklineLimit).toReversed().map((r) => ({
                id: r.id,
                status: r.status,
                timestamp: r.timestamp,
              })),
            });
          }

          // Evaluate current status (runs are in DESC order - newest first - as evaluateHealthStatus expects).
          // For a paused configuration the runs are stale (execution is skipped),
          // so the evaluated `status` is NOT a meaningful current verdict — the
          // frontend renders a "Paused" pill from the `paused` flag instead.
          // We still compute it so the historical/sparkline path stays uniform,
          // and so a non-paused consumer that ignores `paused` sees a best-
          // effort status rather than a hard null. `aggregateStatus` is the
          // worst-wins-across-envs rollup derived above (it equals what
          // evaluateHealthStatus would return on the flat pool if only ONE env is
          // present, preserving per-check single-env behavior).
          const status = aggregateStatus;

          checks.push({
            configurationId: assoc.configurationId,
            configurationName: assoc.configName,
            strategyId: assoc.strategyId,
            intervalSeconds: assoc.intervalSeconds,
            enabled: assoc.enabled,
            paused: assoc.paused,
            status,
            stateThresholds: thresholds,
            // Surface the per-assignment environment selector so the frontend can
            // treat a slice whose env was disabled for THIS assignment as orphaned
            // (system membership alone can't tell - the env is still in the system).
            environmentIds: assoc.environmentIds,
            lastSuccessfulRunAt: checkLastSuccessfulRunAt,
            recentRuns: chronologicalRuns.map((r) => ({
              id: r.id,
              status: r.status,
              timestamp: r.timestamp,
              environmentId: r.environmentId,
            })),
            perEnvironment,
          });
        }

        return checks;
      },
    });

    return { systemId, checks };
  }

  /**
   * Get paginated health check run history (public - no result data).
   * @param sortOrder - 'asc' for chronological (oldest first), 'desc' for reverse (newest first)
   */
  async getHistory(props: {
    systemId?: string;
    configurationId?: string;
    startDate?: Date;
    endDate?: Date;
    sourceFilter?: string;
    statusFilter?: HealthCheckStatus[];
    environmentId?: string | null;
    limit?: number;
    offset?: number;
    sortOrder: "asc" | "desc";
    /**
     * Caller visibility (status-run-scope.ts): rows matching ANY clause; a
     * present list restricts that dimension. Absent = unrestricted, an empty
     * clause list = nothing visible.
     */
    scope?: StatusRunFilter[];
  }) {
    const {
      systemId,
      configurationId,
      startDate,
      endDate,
      sourceFilter,
      statusFilter,
      environmentId,
      limit = 10,
      offset = 0,
      sortOrder,
      scope,
    } = props;

    const scopeCondition = statusRunScopeCondition(scope);
    if (scopeCondition === "nothing") {
      return { runs: [], total: 0 };
    }

    const conditions = [];
    if (scopeCondition) conditions.push(scopeCondition);
    if (systemId) conditions.push(eq(healthCheckRuns.systemId, systemId));
    if (configurationId)
      conditions.push(eq(healthCheckRuns.configurationId, configurationId));
    if (startDate) conditions.push(gte(healthCheckRuns.timestamp, startDate));
    if (endDate) conditions.push(lte(healthCheckRuns.timestamp, endDate));

    // Source filtering: "local" = no sourceId, UUID = specific satellite
    if (sourceFilter === "local") {
      conditions.push(isNull(healthCheckRuns.sourceId));
    } else if (sourceFilter) {
      conditions.push(eq(healthCheckRuns.sourceId, sourceFilter));
    }

    // Status filtering (e.g. only failing runs)
    if (statusFilter && statusFilter.length > 0) {
      conditions.push(inArray(healthCheckRuns.status, statusFilter));
    }

    // Environment filtering (server-side). `null` selects the env-less slice;
    // a string selects that env; `undefined` leaves all envs in the window.
    // The drawer relies on this to scope its Recent Runs table to the env the
    // operator clicked, so the total + the paginated rows reflect only the
    // (check, environment) pair — not the mixed-env pool.
    if (environmentId === null) {
      conditions.push(isNull(healthCheckRuns.environmentId));
    } else if (environmentId !== undefined) {
      conditions.push(eq(healthCheckRuns.environmentId, environmentId));
    }

    // Build where clause
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Get total count using drizzle $count
    const total = await this.db.$count(healthCheckRuns, whereClause);

    // Get paginated runs with requested sort order
    let query = this.db.select().from(healthCheckRuns);
    if (whereClause) {
      // @ts-expect-error drizzle-orm type mismatch
      query = query.where(whereClause);
    }
    const runs = await query
      .orderBy(...runHistoryOrder({ sortOrder }))
      .limit(limit)
      .offset(offset);

    // Return without result field for public access (latencyMs is public data)
    return {
      runs: runs.map((run) => ({
        id: run.id,
        configurationId: run.configurationId,
        systemId: run.systemId,
        status: run.status,
        timestamp: run.timestamp,
        latencyMs: run.latencyMs ?? undefined,
        environmentId: run.environmentId ?? undefined,
        sourceId: run.sourceId ?? undefined,
        sourceLabel: run.sourceLabel ?? undefined,
      })),
      total,
    };
  }

  /**
   * Compact run statistics over a window: totals + a small, capped bucket series.
   * Backs the `healthcheck.runStats` AI tool so the assistant can answer
   * "how often / how much downtime / uptime over the last N days" WITHOUT pulling
   * thousands of raw rows into its context. Counted in the database, from the
   * hourly and daily summaries where the raw runs are gone (`readRunStats`).
   * Same public gate as `getHistory` (no `result` payload is read).
   */
  async getRunStats(props: {
    systemId?: string;
    configurationId?: string;
    startDate: Date;
    endDate: Date;
    sourceFilter?: string;
    statusFilter?: HealthCheckStatus[];
    environmentId?: string | null;
    /** Runs of any of these environments; a run without one is not counted. */
    environmentIds?: string[];
    maxBuckets?: number;
    /** Caller visibility clauses; same semantics as `getHistory`. */
    scope?: StatusRunFilter[];
  }): Promise<RunStats> {
    const { systemId, startDate, endDate, maxBuckets = 24, scope, ...filter } = props;
    const none = summarizeRunStats({ parts: [], startDate, endDate, maxBuckets });
    if (statusRunScopeCondition(scope) === "nothing") return none;
    const stats = await readRunStats({
      db: this.db,
      filter: {
        ...filter,
        ...(systemId ? { systemIds: [systemId] } : {}),
        scope: (table) => {
          const condition = statusRunScopeCondition(scope, table);
          return condition === "nothing" ? sql`false` : condition;
        },
      },
      startDate,
      endDate,
      maxBuckets,
    });
    return stats[""] ?? none;
  }

  /**
   * Bulk variant of {@link getRunStats}: the stats summary of MANY systems over
   * one shared window in a SINGLE grouped read, instead of an N+1 fan-out of
   * per-system `getRunStats` calls. Each entry is identical to what
   * `getRunStats({ systemId })` would return. Systems with no runs in the window
   * are OMITTED from the record ("no runs => nothing to report").
   */
  async getBulkRunStats(props: {
    systemIds: string[];
    startDate: Date;
    endDate: Date;
    environmentIds?: string[];
    maxBuckets?: number;
    /** `false` leaves `p95LatencyMs` out. */
    percentiles?: boolean;
  }): Promise<Record<string, RunStats>> {
    const { systemIds, startDate, endDate, environmentIds, maxBuckets = 24, percentiles } = props;
    if (systemIds.length === 0) return {};
    return readRunStats({
      db: this.db,
      filter: { systemIds, environmentIds },
      groupBy: "systemId",
      startDate,
      endDate,
      maxBuckets,
      percentiles,
    });
  }

  /**
   * Per-check run statistics of one system over one window in a SINGLE grouped
   * read. Backs the hub's heartbeat strips; checks without runs are omitted.
   */
  async getSystemCheckHeartbeats(props: {
    systemId: string;
    startDate: Date;
    endDate: Date;
    buckets?: number;
    environmentId?: string | null;
  }): Promise<Record<string, RunStats>> {
    const { systemId, startDate, endDate, buckets = 96, environmentId } = props;
    return readRunStats({
      db: this.db,
      filter: { systemIds: [systemId], environmentId },
      groupBy: "configurationId",
      startDate,
      endDate,
      maxBuckets: buckets,
    });
  }

  /**
   * Get detailed health check run history with full result data.
   * Restricted to users with manage access.
   * @param sortOrder - 'asc' for chronological (oldest first), 'desc' for reverse (newest first)
   */
  /**
   * Distinct system ids that have at least one recorded run - the candidate
   * set for scoping the run-history feed by SYSTEM manage access (a system's
   * owning team sees every run of that system).
   */
  async getRunSystemIds(): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ systemId: healthCheckRuns.systemId })
      .from(healthCheckRuns);
    return rows.map((r) => r.systemId);
  }

  async getDetailedHistory(props: {
    systemId?: string;
    configurationId?: string;
    /**
     * The runs the caller may read (`history-access.ts`), applied on TOP of the
     * other filters: both `total` and the page respect it. Omitted: every run.
     */
    access?: readonly HistoryClause[];
    startDate?: Date;
    endDate?: Date;
    sourceFilter?: string;
    statusFilter?: HealthCheckStatus[];
    /**
     * Verdict split of failing runs, applied in SQL (see
     * `run-verdict-filters.ts`): `transport` = the probe could not complete,
     * `failed` = unhealthy because a rule failed.
     */
    verdictFilter?: RunVerdictFilter;
    /** Only runs where the rule with this semantic key failed or errored. */
    failingRuleKey?: string;
    /** Only the newest run that did not pass of each of these (check, system) pairs. */
    latestFailureOf?: ReadonlyArray<{ configurationId: string; systemId: string }>;
    environmentId?: string | null;
    limit?: number;
    offset?: number;
    sortOrder: "asc" | "desc";
  }) {
    const {
      systemId,
      configurationId,
      access,
      startDate,
      endDate,
      sourceFilter,
      statusFilter,
      verdictFilter,
      failingRuleKey,
      latestFailureOf,
      environmentId,
      limit = 10,
      offset = 0,
      sortOrder,
    } = props;

    const conditions = [];
    if (systemId) conditions.push(eq(healthCheckRuns.systemId, systemId));
    if (configurationId)
      conditions.push(eq(healthCheckRuns.configurationId, configurationId));
    if (access) {
      conditions.push(
        historyClausesSql({
          clauses: access,
          configurationColumn: healthCheckRuns.configurationId,
          systemColumn: healthCheckRuns.systemId,
        }),
      );
    }
    if (startDate) conditions.push(gte(healthCheckRuns.timestamp, startDate));
    if (endDate) conditions.push(lte(healthCheckRuns.timestamp, endDate));

    // Source filtering: "local" = no sourceId, UUID = specific satellite
    if (sourceFilter === "local") {
      conditions.push(isNull(healthCheckRuns.sourceId));
    } else if (sourceFilter) {
      conditions.push(eq(healthCheckRuns.sourceId, sourceFilter));
    }

    // Status filtering (e.g. only failing runs)
    if (statusFilter && statusFilter.length > 0) {
      conditions.push(inArray(healthCheckRuns.status, statusFilter));
    }

    // Verdict + failing-rule filters run in SQL so `total` and the pages
    // agree with the filter (the viewer used to narrow only the loaded page).
    if (verdictFilter) conditions.push(runVerdictFilterSql({ verdict: verdictFilter }));
    if (failingRuleKey) conditions.push(failingRuleSql({ ruleKey: failingRuleKey }));
    if (latestFailureOf && latestFailureOf.length > 0) {
      conditions.push(latestFailureSql({ checks: latestFailureOf, environmentId }));
    }

    // Server-side env filter; same semantics as `getHistory`.
    if (environmentId === null) {
      conditions.push(isNull(healthCheckRuns.environmentId));
    } else if (environmentId !== undefined) {
      conditions.push(eq(healthCheckRuns.environmentId, environmentId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const total = await this.db.$count(healthCheckRuns, whereClause);

    let query = this.db.select().from(healthCheckRuns);
    if (whereClause) {
      // @ts-expect-error drizzle-orm type mismatch
      query = query.where(whereClause);
    }
    const runs = await query
      .orderBy(...runHistoryOrder({ sortOrder }))
      .limit(limit)
      .offset(offset);

    // Return with full result data for manage access
    return {
      runs: runs.map((run) => ({
        id: run.id,
        configurationId: run.configurationId,
        systemId: run.systemId,
        status: run.status,
        result: run.result ?? {},
        timestamp: run.timestamp,
        latencyMs: run.latencyMs ?? undefined,
        environmentId: run.environmentId ?? undefined,
        sourceId: run.sourceId ?? undefined,
        sourceLabel: run.sourceLabel ?? undefined,
      })),
      total,
    };
  }

  /**
   * Get a single health check run by its ID.
   */
  /** The raw responses captured for a run (no authorization; see router). */
  async getRunCaptures(props: { runId: string }) {
    return readRunCaptures({ db: this.db, runId: props.runId });
  }

  async getRunById(props: { runId: string }) {
    const run = await this.db
      .select()
      .from(healthCheckRuns)
      .where(eq(healthCheckRuns.id, props.runId))
      .limit(1);

    if (run.length === 0) {
      return;
    }

    const r = run[0];
    return {
      id: r.id,
      configurationId: r.configurationId,
      systemId: r.systemId,
      status: r.status,
      result: r.result ?? {},
      timestamp: r.timestamp,
      latencyMs: r.latencyMs ?? undefined,
      environmentId: r.environmentId ?? undefined,
      sourceId: r.sourceId ?? undefined,
      sourceLabel: r.sourceLabel ?? undefined,
    };
  }

  /**
   * Get aggregated health check history with dynamically-sized buckets.
   * Queries all three tiers (raw, hourly, daily) and merges with priority.
   * Bucket interval is calculated as (endDate - startDate) / targetPoints.
   */
  async getAggregatedHistory(
    props: {
      systemId: string;
      configurationId: string;
      startDate: Date;
      endDate: Date;
      sourceFilter?: string;
      targetPoints?: number;
      environmentId?: string | null;
    },
    options: { includeAggregatedResult: boolean },
  ) {
    const {
      systemId,
      configurationId,
      startDate,
      endDate,
      sourceFilter,
      targetPoints = 500,
      environmentId,
    } = props;

    // Calculate dynamic bucket interval
    const rangeMs = endDate.getTime() - startDate.getTime();
    const MIN_INTERVAL_MS = 1000; // 1 second minimum
    const bucketIntervalMs = Math.max(rangeMs / targetPoints, MIN_INTERVAL_MS);
    const bucketIntervalSeconds = Math.round(bucketIntervalMs / 1000);

    // Get the configuration to find the strategy
    const [config] = await this.db
      .select()
      .from(healthCheckConfigurations)
      .where(eq(healthCheckConfigurations.id, configurationId))
      .limit(1);

    // Look up strategy for mergeResult function (only if needed)
    const strategy =
      options.includeAggregatedResult && config && this.registry
        ? this.registry.getStrategy(config.strategyId)
        : undefined;

    // Server-side env filter applied to ALL three tiers (raw runs, hourly
    // and daily aggregates), since `health_check_runs.environment_id` and
    // `health_check_aggregates.environment_id` are the same env-id domain.
    // The bucket uniqueness on `health_check_aggregates` includes `environmentId`
    // (with NULLS NOT DISTINCT), so `isNull(...)` selects the env-less buckets
    // and `eq(...)` selects that env's buckets.
    const envRunCondition =
      environmentId === undefined
        ? undefined
        : environmentId === null
          ? isNull(healthCheckRuns.environmentId)
          : eq(healthCheckRuns.environmentId, environmentId);
    const envAggCondition =
      environmentId === undefined
        ? undefined
        : environmentId === null
          ? isNull(healthCheckAggregates.environmentId)
          : eq(healthCheckAggregates.environmentId, environmentId);

    // Build source condition for raw runs
    const rawConditions = [
      eq(healthCheckRuns.systemId, systemId),
      eq(healthCheckRuns.configurationId, configurationId),
      gte(healthCheckRuns.timestamp, startDate),
      // To the end of the last hour, to tell whether it is stored completely.
      lt(healthCheckRuns.timestamp, new Date(getHourBucketStart(endDate).getTime() + 3_600_000)),
      ...(sourceFilter === "local"
        ? [isNull(healthCheckRuns.sourceId)]
        : sourceFilter
          ? [eq(healthCheckRuns.sourceId, sourceFilter)]
          : []),
      ...(envRunCondition ? [envRunCondition] : []),
    ];

    // Build source condition for hourly aggregates
    const hourlyConditions = [
      eq(healthCheckAggregates.systemId, systemId),
      eq(healthCheckAggregates.configurationId, configurationId),
      eq(healthCheckAggregates.bucketSize, "hourly"),
      gte(healthCheckAggregates.bucketStart, startDate),
      lte(healthCheckAggregates.bucketStart, endDate),
      ...(sourceFilter === "local"
        ? [isNull(healthCheckAggregates.sourceId)]
        : sourceFilter
          ? [eq(healthCheckAggregates.sourceId, sourceFilter)]
          : []),
      ...(envAggCondition ? [envAggCondition] : []),
    ];

    // Build source condition for daily aggregates
    const dailyConditions = [
      eq(healthCheckAggregates.systemId, systemId),
      eq(healthCheckAggregates.configurationId, configurationId),
      eq(healthCheckAggregates.bucketSize, "daily"),
      gte(healthCheckAggregates.bucketStart, startDate),
      lte(healthCheckAggregates.bucketStart, endDate),
      ...(sourceFilter === "local"
        ? [isNull(healthCheckAggregates.sourceId)]
        : sourceFilter
          ? [eq(healthCheckAggregates.sourceId, sourceFilter)]
          : []),
      ...(envAggCondition ? [envAggCondition] : []),
    ];

    // Summaries first: a run is written together with its summary, so the raw
    // runs read afterwards are never fewer than the summaries count.
    const [hourlyAggregates, dailyAggregates] = await Promise.all([
      this.db
        .select()
        .from(healthCheckAggregates)
        .where(and(...hourlyConditions))
        .orderBy(healthCheckAggregates.bucketStart),
      this.db
        .select()
        .from(healthCheckAggregates)
        .where(and(...dailyConditions))
        .orderBy(healthCheckAggregates.bucketStart),
    ]);
    const rawRuns = await this.db
      .select()
      .from(healthCheckRuns)
      .where(and(...rawConditions))
      .orderBy(healthCheckRuns.timestamp);

    const selected = selectTieredData({
      rawRuns,
      aggregates: [...hourlyAggregates, ...dailyAggregates],
    });

    // Normalize raw runs to buckets using target interval for proper aggregation
    // This ensures aggregatedResult is computed per target bucket, not per sub-bucket
    const rawBuckets = this.normalizeRawRunsToBuckets({
      runs: selected.rawRuns.filter((run) => run.timestamp <= endDate),
      bucketIntervalMs: bucketIntervalMs,
      rangeStart: startDate,
      strategy,
    });

    // Normalize hourly and daily aggregates to NormalizedBucket format
    const HOURLY_MS = 60 * 60 * 1000;
    const DAILY_MS = 24 * 60 * 60 * 1000;

    const summaryBuckets: NormalizedBucket[] = selected.aggregates.map((agg) => ({
      bucketStart: agg.bucketStart,
      bucketEndMs:
        agg.bucketStart.getTime() + (agg.bucketSize === "daily" ? DAILY_MS : HOURLY_MS),
      runCount: agg.runCount,
      healthyCount: agg.healthyCount,
      degradedCount: agg.degradedCount,
      unhealthyCount: agg.unhealthyCount,
      latencySumMs: agg.latencySumMs ?? undefined,
      latencyCount: latencySampleCount(agg),
      minLatencyMs: agg.minLatencyMs ?? undefined,
      maxLatencyMs: agg.maxLatencyMs ?? undefined,
      p95LatencyMs: agg.p95LatencyMs ?? undefined,
      aggregatedResult: agg.aggregatedResult ?? undefined,
      sourceTier: agg.bucketSize,
    }));

    const mergedBuckets = [...summaryBuckets, ...rawBuckets].toSorted(
      (a, b) => a.bucketStart.getTime() - b.bucketStart.getTime(),
    );

    // Re-aggregate to target bucket interval with automatic strategy and collector merging
    const targetBuckets = config
      ? reaggregateBuckets({
          sourceBuckets: mergedBuckets,
          targetIntervalMs: bucketIntervalMs,
          rangeStart: startDate,
          rangeEnd: endDate,
          collectorRegistry: this.collectorRegistry,
          registry: this.registry,
          strategyId: config.strategyId,
        })
      : mergedBuckets;

    // Convert to output format
    const buckets = targetBuckets.map((bucket) => {
      const successRate =
        bucket.runCount > 0 ? bucket.healthyCount / bucket.runCount : 0;
      const avgLatencyMs =
        bucket.latencySumMs !== undefined && bucket.latencyCount > 0
          ? Math.round(bucket.latencySumMs / bucket.latencyCount)
          : undefined;

      const baseBucket = {
        bucketStart: bucket.bucketStart,
        bucketEnd: new Date(bucket.bucketEndMs),
        bucketIntervalSeconds,
        runCount: bucket.runCount,
        healthyCount: bucket.healthyCount,
        degradedCount: bucket.degradedCount,
        unhealthyCount: bucket.unhealthyCount,
        successRate,
        avgLatencyMs,
        minLatencyMs: bucket.minLatencyMs,
        maxLatencyMs: bucket.maxLatencyMs,
        p95LatencyMs: bucket.p95LatencyMs,
      };

      // Include aggregatedResult if available (only from raw data)
      if (options.includeAggregatedResult && bucket.aggregatedResult) {
        return {
          ...baseBucket,
          aggregatedResult: bucket.aggregatedResult,
        };
      }

      return baseBucket;
    });

    return { buckets, bucketIntervalSeconds };
  }

  /**
   * Normalize raw runs into buckets for merging with aggregate tiers.
   */
  private normalizeRawRunsToBuckets(params: {
    runs: Array<{
      id: string;
      status: "healthy" | "unhealthy" | "degraded";
      timestamp: Date;
      latencyMs: number | null;
      result: Record<string, unknown> | null;
    }>;
    bucketIntervalMs: number;
    rangeStart: Date;
    strategy?: Pick<HealthCheckStrategy, "mergeResult">;
  }): NormalizedBucket[] {
    const { runs, bucketIntervalMs, rangeStart, strategy } = params;

    if (runs.length === 0) {
      return [];
    }

    // Group runs by bucket
    const bucketMap = new Map<
      string,
      {
        bucketStart: Date;
        runs: Array<{
          status: "healthy" | "unhealthy" | "degraded";
          latencyMs: number | undefined;
          metadata?: Record<string, unknown>;
        }>;
      }
    >();

    for (const run of runs) {
      const bucketStart = this.getBucketStartDynamic(
        run.timestamp,
        rangeStart,
        bucketIntervalMs,
      );
      const key = bucketStart.toISOString();

      if (!bucketMap.has(key)) {
        bucketMap.set(key, { bucketStart, runs: [] });
      }

      const storedResult = run.result as {
        metadata?: Record<string, unknown>;
      } | null;

      bucketMap.get(key)!.runs.push({
        status: run.status,
        latencyMs: run.latencyMs ?? undefined,
        metadata: storedResult?.metadata ?? undefined,
      });
    }

    // Convert to NormalizedBucket format
    const result: NormalizedBucket[] = [];

    for (const [, bucket] of bucketMap) {
      const { healthyCount, degradedCount, unhealthyCount } = countStatuses(
        bucket.runs,
      );
      const latencies = extractLatencies(bucket.runs);
      const latencyStats = calculateLatencyStats(latencies);

      // Compute aggregatedResult if strategy is available (using incremental mergeResult)
      let aggregatedResult: Record<string, unknown> | undefined;
      if (strategy) {
        // Incrementally merge each run's result
        let strategyResult:
          | ReturnType<HealthCheckStrategy["mergeResult"]>
          | undefined;
        for (const run of bucket.runs) {
          strategyResult = strategy.mergeResult({ existing: strategyResult, run });
        }

        // Aggregate collector data if collector registry is available
        let collectorsAggregated: Record<string, unknown> | undefined;
        if (this.collectorRegistry) {
          collectorsAggregated = aggregateCollectorData(
            bucket.runs,
            this.collectorRegistry,
          );
        }

        // Per-assertion pass/fail counts (platform-owned, sibling of
        // `collectors` — see assertion-analytics in healthcheck-common).
        const assertionStats = foldRunAssertionStats(bucket.runs);

        aggregatedResult = {
          ...strategyResult,
          ...(collectorsAggregated ? { collectors: collectorsAggregated } : {}),
          ...(assertionStats === undefined
            ? {}
            : { [ASSERTIONS_AGG_KEY]: assertionStats }),
        };
      }

      result.push({
        bucketStart: bucket.bucketStart,
        bucketEndMs: bucket.bucketStart.getTime() + bucketIntervalMs,
        runCount: bucket.runs.length,
        healthyCount,
        degradedCount,
        unhealthyCount,
        latencySumMs: latencyStats.latencySumMs,
        latencyCount: latencies.length,
        minLatencyMs: latencyStats.minLatencyMs,
        maxLatencyMs: latencyStats.maxLatencyMs,
        p95LatencyMs: latencyStats.p95LatencyMs,
        aggregatedResult,
        sourceTier: "raw",
      });
    }

    return result;
  }

  /**
   * Calculate bucket start time for dynamic interval sizing.
   * Aligns buckets to the query start time.
   */

  private getBucketStartDynamic(
    timestamp: Date,
    rangeStart: Date,
    intervalMs: number,
  ): Date {
    const offsetMs = timestamp.getTime() - rangeStart.getTime();
    const bucketIndex = Math.floor(offsetMs / intervalMs);
    return new Date(rangeStart.getTime() + bucketIndex * intervalMs);
  }

  /**
   * Map a stored configuration row to the public DTO, migrating the
   * (UNVERSIONED) strategy + collector configs via assume-v1-on-read so the
   * read API (router / frontend / gitops `getConfiguration`) returns migrated
   * shapes. Migrations are idempotent, so an already-current config is a
   * no-op. An unregistered strategy/collector or a failed migrate falls back
   * to the raw stored blob rather than dropping the configuration.
   */
  private async mapConfig(
    row: InferSelectModel<typeof healthCheckConfigurations>,
  ): Promise<HealthCheckConfiguration> {
    const assignmentDefaults = readAssignmentDefaults(row.assignmentDefaults);
    return {
      id: row.id,
      name: row.name,
      strategyId: row.strategyId,
      config: await this.migrateStrategyConfig(row.strategyId, row.config),
      collectors: await this.migrateCollectorEntries(row.collectors),
      intervalSeconds: row.intervalSeconds,
      paused: row.paused,
      ...(assignmentDefaults ? { assignmentDefaults } : {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * Migrate a stored strategy config via assume-v1-on-read. Falls back to the
   * raw blob when the strategy is not registered or the migrate/validate
   * throws, so a read never drops a configuration on a transient mismatch.
   */
  private async migrateStrategyConfig(
    strategyId: string,
    rawConfig: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const strategy = this.registry.getStrategy(strategyId);
    if (!strategy) return rawConfig;
    try {
      const migrated = await strategy.config.parseStoredAssumingV1({ rawData: rawConfig });
      return { ...migrated };
    } catch {
      return rawConfig;
    }
  }

  /**
   * Migrate each collector entry's stored config via assume-v1-on-read,
   * preserving id/collectorId/assertions. Falls back to the raw entry config
   * when the collector is not registered or migrate/validate throws.
   */
  private async migrateCollectorEntries(
    collectors: CollectorConfigEntry[] | null,
  ): Promise<CollectorConfigEntry[] | undefined> {
    if (!collectors || collectors.length === 0) return undefined;
    return Promise.all(
      collectors.map(async (stored) => {
        // A rule 0.x accepted may not fit today's schema: read it leniently.
        // The answer of the API is cut to its limits in `configurationForApi`.
        const entry: CollectorConfigEntry =
          stored.assertions === undefined
            ? stored
            : { ...stored, assertions: readStoredRules(stored.assertions) };
        const registered = this.collectorRegistry?.getCollector(
          entry.collectorId,
        );
        if (!registered) return entry;
        try {
          const migrated = await registered.collector.config.parseStoredAssumingV1({
            rawData: entry.config,
          });
          // A registered collector's config schema is always an object, so a
          // successful migrate yields a record; fall back to the raw entry if
          // the validated value is somehow not object-shaped.
          if (!isConfigRecord(migrated)) return entry;
          return { ...entry, config: { ...migrated } };
        } catch {
          return entry;
        }
      }),
    );
  }

  /** Every satellite id that a check or an assignment refers to. */
  async getReferencedSatelliteIds(): Promise<string[]> {
    const ids = new Set<string>();
    const assignments = await this.db
      .select({
        satelliteIds: systemHealthChecks.satelliteIds,
        satelliteEnvironmentIds: systemHealthChecks.satelliteEnvironmentIds,
      })
      .from(systemHealthChecks);
    for (const { satelliteIds, satelliteEnvironmentIds } of assignments) {
      for (const id of satelliteIds ?? []) ids.add(id);
      for (const id of Object.keys(satelliteEnvironmentIds ?? {})) ids.add(id);
    }
    const configurations = await this.db
      .select({ assignmentDefaults: healthCheckConfigurations.assignmentDefaults })
      .from(healthCheckConfigurations)
      .where(isNotNull(healthCheckConfigurations.assignmentDefaults));
    for (const { assignmentDefaults } of configurations) {
      const defaults = readAssignmentDefaults(assignmentDefaults);
      for (const id of defaults?.satelliteIds ?? []) ids.add(id);
    }
    return [...ids];
  }

  /** Whether the result named by this key is stored already. */
  async isRunRecorded(idempotencyKey: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: healthCheckRuns.id })
      .from(healthCheckRuns)
      .where(eq(healthCheckRuns.idempotencyKey, idempotencyKey))
      .limit(1);
    return rows.length > 0;
  }

  /**
   * Remove a satellite ID from all systemHealthChecks.satelliteIds arrays.
   * Called when a satellite is deleted via the satellite.removed hook.
   * Returns the configurations whose check-level defaults, and those whose
   * assignments, were rewritten, so the caller announces their change.
   */
  async scrubSatelliteFromAssociations(
    satelliteId: string,
    options?: WriteTransactionOptions<ScrubbedConfigurations>,
  ): Promise<ScrubbedConfigurations> {
    // ONE transaction: every rewrite and the hook (the outbox event) commit
    // or roll back together.
    return this.db.transaction(async (tx) => {
    const defaultsConfigurationIds: string[] = [];
    const assignmentConfigurationIds = new Set<string>();
    // Check-level defaults first, so no new inheriting assignment picks up
    // the deleted satellite.
    const configurations = await tx
      .select({
        id: healthCheckConfigurations.id,
        assignmentDefaults: healthCheckConfigurations.assignmentDefaults,
      })
      .from(healthCheckConfigurations)
      .where(isNotNull(healthCheckConfigurations.assignmentDefaults));
    for (const configuration of configurations) {
      const next = removeSatelliteFromDefaults({
        defaults: readAssignmentDefaults(configuration.assignmentDefaults),
        satelliteId,
      });
      if (next === false) continue;
      await tx
        .update(healthCheckConfigurations)
        .set({ assignmentDefaults: next ?? null, updatedAt: new Date() })
        .where(eq(healthCheckConfigurations.id, configuration.id));
      defaultsConfigurationIds.push(configuration.id);
    }

    // Get all associations that reference this satellite
    const associations = await tx
      .select({
        systemId: systemHealthChecks.systemId,
        configurationId: systemHealthChecks.configurationId,
        satelliteIds: systemHealthChecks.satelliteIds,
        satelliteEnvironmentIds: systemHealthChecks.satelliteEnvironmentIds,
      })
      .from(systemHealthChecks);

    // Update each association that contains this satellite ID
    for (const assoc of associations) {
      const { [satelliteId]: scope, ...otherScopes } =
        assoc.satelliteEnvironmentIds ?? {};
      if (!assoc.satelliteIds?.includes(satelliteId) && scope === undefined) {
        continue;
      }
      const updated = (assoc.satelliteIds ?? []).filter(
        (id) => id !== satelliteId,
      );
      await tx
        .update(systemHealthChecks)
        .set({
          // NULL, not undefined: undefined leaves the column as it is.
          satelliteIds: updated.length > 0 ? updated : null,
          satelliteEnvironmentIds:
            Object.keys(otherScopes).length > 0 ? otherScopes : null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(systemHealthChecks.systemId, assoc.systemId),
            eq(systemHealthChecks.configurationId, assoc.configurationId),
          ),
        );
      assignmentConfigurationIds.add(assoc.configurationId);
    }
    const scrubbed = {
      defaultsConfigurationIds,
      assignmentConfigurationIds: [...assignmentConfigurationIds],
    };
    await options?.inTransaction?.({ tx, ...scrubbed });
    return scrubbed;
    });
  }

  /**
   * Get all health check assignments for a specific satellite.
   * Returns the full configuration payload needed for the satellite to execute checks.
   */
  async getAssignmentsForSatellite(satelliteId: string) {
    const matching = await this.db
      .select({
        systemId: systemHealthChecks.systemId,
        environmentIds: systemHealthChecks.environmentIds,
        satelliteEnvironmentIds: systemHealthChecks.satelliteEnvironmentIds,
        config: healthCheckConfigurations,
      })
      .from(systemHealthChecks)
      .innerJoin(
        healthCheckConfigurations,
        eq(systemHealthChecks.configurationId, healthCheckConfigurations.id),
      )
      .where(runsOnSatellite(satelliteId))
      // A fixed order: the same assignments always read the same.
      .orderBy(systemHealthChecks.systemId, systemHealthChecks.configurationId);

    // Resolve human-readable system name + free-form metadata once per distinct
    // systemId. A failed read throws, like the environments below: the values
    // are part of what the check sends, so a made-up name would change it. The
    // metadata rides the assignment so satellite runs
    // template `{{ system.metadata.<key> }}` identically to local runs. `null`
    // means the catalog has no such system.
    interface AssignedSystem {
      name: string;
      metadata: Record<string, unknown>;
    }
    const systemCache = new Map<string, AssignedSystem | null>();
    const resolveSystem = async (
      systemId: string,
    ): Promise<AssignedSystem | null> => {
      const cached = systemCache.get(systemId);
      if (cached !== undefined) return cached;

      let resolved: AssignedSystem | null = {
        name: unknownName({ thing: "system" }),
        metadata: {},
      };
      if (this.catalogClient) {
        const system = await this.catalogClient.getSystem({ systemId });
        resolved = system
          ? { name: system.name, metadata: system.metadata ?? {} }
          : null;
      }
      systemCache.set(systemId, resolved);
      return resolved;
    };

    // The system's current environment membership, resolved once per distinct
    // system. A satellite must fan out exactly as the local executor does, or
    // its results land env-less and every per-environment surface loses them.
    // A failed read throws: the satellite keeps the assignments it has, which
    // beats running its checks against no environment.
    const membershipCache = new Map<string, Environment[]>();
    const resolveMembership = async (
      systemId: string,
    ): Promise<Environment[]> => {
      const cached = membershipCache.get(systemId);
      if (cached !== undefined) return cached;
      const membership = this.catalogClient
        ? await this.catalogClient.resolveSystemEnvironments({ systemId })
        : [];
      membershipCache.set(systemId, membership);
      return membership;
    };

    const assignments = [];
    for (const { config, ...assoc } of matching) {
      const system = await resolveSystem(assoc.systemId);
      // Deleted a moment ago: its assignments are removed separately, so they
      // can still be here when the satellites are told about the deletion.
      if (system === null) continue;
      // The assignment decides which environments exist for this check; the
      // satellite decides which of those IT is responsible for. Narrowing in
      // that order is what lets a prod satellite run only prod, and stops any
      // satellite widening its own scope.
      const slices = resolveSatelliteRunSlices({
        environmentIds: assoc.environmentIds,
        membership: await resolveMembership(assoc.systemId),
        satelliteEnvironmentIds: assoc.satelliteEnvironmentIds?.[satelliteId],
      });
      // The selected environments are gone: there is nothing to run here. An
      // empty list would mean "run once without an environment".
      if (slices.length === 0) continue;
      const environments = slices.filter((slice) => slice !== null);
      assignments.push({
        configId: config.id,
        systemId: assoc.systemId,
        strategyId: config.strategyId,
        // In today's shape, whatever version stored them: the agent has no
        // way to know under which one they were written.
        config: await this.migrateStrategyConfig(config.strategyId, config.config),
        collectors: await this.migrateCollectorEntries(config.collectors),
        intervalSeconds: config.intervalSeconds,
        // Curated run-context metadata exposed to satellite collectors.
        configName: config.name,
        systemName: system.name,
        systemMetadata: system.metadata,
        // One run per environment, mirroring the local fan-out. Empty means a
        // single env-less run (the system has no environments, or this
        // assignment opted out with `[]`).
        environments,
      });
    }

    return assignments;
  }

  /**
   * One check a satellite is assigned to run now, for some system. A single
   * read without the catalog: it is asked for every secret of every run.
   */
  async getAssignedCheck({
    satelliteId,
    configId,
  }: {
    satelliteId: string;
    configId: string;
  }) {
    const [row] = await this.db
      .select({
        strategyId: healthCheckConfigurations.strategyId,
        config: healthCheckConfigurations.config,
        collectors: healthCheckConfigurations.collectors,
      })
      .from(systemHealthChecks)
      .innerJoin(
        healthCheckConfigurations,
        eq(systemHealthChecks.configurationId, healthCheckConfigurations.id),
      )
      .where(
        and(
          runsOnSatellite(satelliteId),
          eq(systemHealthChecks.configurationId, configId),
        ),
      )
      .limit(1);
    if (!row) return;
    return {
      configId,
      strategyId: row.strategyId,
      config: await this.migrateStrategyConfig(row.strategyId, row.config),
      collectors: await this.migrateCollectorEntries(row.collectors),
    };
  }

  async getRunsForAnalysis(props: {
    startDate: Date;
    limitPerAssignment?: number;
    sample?: "latest" | "even";
    periods?: ReadonlyArray<{
      configurationId: string;
      systemId?: string;
      startDate: Date;
    }>;
  }) {
    const {
      startDate,
      limitPerAssignment = 200,
      sample = "latest",
      periods = [],
    } = props;

    const startDates = new Map(
      periods.map((period) => [periodKey(period), period.startDate]),
    );

    // Fetch all active associations
    const activeAssignments = await this.db
      .select({
        systemId: systemHealthChecks.systemId,
        configurationId: systemHealthChecks.configurationId,
      })
      .from(systemHealthChecks)
      .where(eq(systemHealthChecks.enabled, true));

    const results = [];

    // For each assignment, fetch the recent runs
    // This endpoint is used specifically for cross-plugin background jobs
    for (const { systemId, configurationId } of activeAssignments) {
      const inPeriod = and(
        eq(healthCheckRuns.systemId, systemId),
        eq(healthCheckRuns.configurationId, configurationId),
        gte(
          healthCheckRuns.timestamp,
          startDates.get(periodKey({ configurationId, systemId })) ??
            startDates.get(periodKey({ configurationId })) ??
            startDate,
        ),
      );
      const runs =
        sample === "even"
          ? await this.readRunsSpreadEvenly({ inPeriod, limit: limitPerAssignment })
          : await this.db
              .select({
                result: healthCheckRuns.result,
                environmentId: healthCheckRuns.environmentId,
              })
              .from(healthCheckRuns)
              .where(inPeriod)
              .orderBy(desc(healthCheckRuns.timestamp))
              .limit(limitPerAssignment);

      results.push({
        systemId,
        configurationId,
        runs: runs.map((r) => ({
          result: r.result,
          environmentId: r.environmentId,
        })),
      });
    }

    return results;
  }

  /**
   * About `limit` runs, newest first, spread evenly over everything `inPeriod`
   * matches. Each environment is thinned out on its own and gets an equal
   * share: environments run in turns, so taking every second run of the whole
   * list could leave one of them out. The newest run of each environment is
   * always part of the result.
   */
  private async readRunsSpreadEvenly({
    inPeriod,
    limit,
  }: {
    inPeriod: SQL | undefined;
    limit: number;
  }) {
    const [counted] = await this.db
      .select({
        environments: countDistinct(
          sql`coalesce(${healthCheckRuns.environmentId}, '')`,
        ),
      })
      .from(healthCheckRuns)
      .where(inPeriod);
    const environments = counted?.environments ?? 0;
    if (environments === 0) return [];
    const share = Math.max(
      MIN_SAMPLED_RUNS_PER_ENVIRONMENT,
      Math.floor(limit / environments),
    );

    // Ranks ids only, so the (large) results of the skipped runs are not read.
    const ranked = this.db
      .select({
        id: healthCheckRuns.id,
        position:
          sql<string>`row_number() over (partition by ${healthCheckRuns.environmentId} order by ${healthCheckRuns.timestamp} desc, ${healthCheckRuns.id})`.as(
            "position",
          ),
        total:
          sql<string>`count(*) over (partition by ${healthCheckRuns.environmentId})`.as(
            "total",
          ),
      })
      .from(healthCheckRuns)
      .where(inPeriod)
      .as("ranked");
    return this.db
      .select({
        result: healthCheckRuns.result,
        environmentId: healthCheckRuns.environmentId,
      })
      .from(ranked)
      .innerJoin(healthCheckRuns, eq(healthCheckRuns.id, ranked.id))
      .where(
        sql`(${ranked.position} - 1) % ceil(${ranked.total}::numeric / ${share}) = 0`,
      )
      .orderBy(desc(healthCheckRuns.timestamp));
  }

  /**
   * Ingest a health check result from a satellite.
   * Stores the run with source attribution (sourceId + sourceLabel)
   * and triggers incremental aggregation to keep charts/availability current.
   *
   * Assertions are evaluated HERE, on the core, not on the satellite: the
   * satellite never held the assertion semantics, so historically
   * satellite-executed checks silently skipped assertions entirely.
   * Evaluating at ingest fixes that for every satellite version with no
   * wire-protocol change. Caveat: buffered results are evaluated against the
   * configuration CURRENT at ingest time. Ephemeral result fields (e.g. raw
   * HTTP bodies) are needed for JSONPath assertions and are stripped right
   * after evaluation, matching what the local executor stores.
   *
   * Secrets: the satellite does not mask. Every secret value the core delivers
   * for this check is resolved again here (memory-only) and masked out of the
   * result and its captures by the SAME post-processing a local run uses, so a
   * target echoing a credential back never stores it in clear. While a secret
   * cannot be resolved the verdict still counts, but the details of the run are
   * not stored: nobody could tell whether they contain it.
   *
   * Returns `undefined` for a check that does not exist or is paused.
   */
  async processSatelliteResult(props: {
    configId: string;
    status: HealthCheckStatus;
    result?: HealthCheckRunResult;
    /**
     * Secret resolution for the masking above. Required (`undefined` only for
     * a harness with no secret services) so a caller cannot skip it silently.
     */
    secretDeps: HealthCheckSecretsDeps | undefined;
  }): Promise<ProcessedSatelliteResult | undefined> {
    const { configId, result } = props;

    // Resolve the config once: its NAME (for the notification the shared
    // post-run path sends), its collector entries (for assertion eval) and
    // its strategy config (for the secret values to mask).
    const [configRow] = await this.db
      .select({
        name: healthCheckConfigurations.name,
        strategyId: healthCheckConfigurations.strategyId,
        config: healthCheckConfigurations.config,
        collectors: healthCheckConfigurations.collectors,
        paused: healthCheckConfigurations.paused,
      })
      .from(healthCheckConfigurations)
      .where(eq(healthCheckConfigurations.id, configId));
    if (!configRow || configRow.paused) return;

    // The shapes the satellite was given (see getAssignmentsForSatellite).
    const entries =
      (await this.migrateCollectorEntries(configRow.collectors)) ?? [];
    const secrets = await resolveCheckSecretValues({
      configurationId: configId,
      strategyId: configRow.strategyId,
      config: await this.migrateStrategyConfig(
        configRow.strategyId,
        configRow.config,
      ),
      collectors: entries,
      registry: this.registry,
      collectorRegistry: this.collectorRegistry,
      deps: props.secretDeps,
    });

    const { status, resultRecord } = gradeSatelliteResult({
      status: props.status,
      result,
      entries,
      collectorRegistry: this.collectorRegistry,
      secretValues: secrets.values,
    });
    return {
      status,
      resultRecord: secrets.complete
        ? resultRecord
        : {
            status,
            ...(result ? { latencyMs: result.latencyMs } : {}),
            message:
              "The details of this run were not stored because a secret of the check could not be read.",
            metadata: {},
          },
      configName: configRow.name,
    };
  }

  /**
   * Insert a processed satellite run + its hourly aggregate WITHOUT the
   * reactive/notify path. This is the fallback ONLY for a host that did not
   * wire the shared post-run reactor (e.g. a test harness); the real host
   * routes satellite results through `persistRunAndReact` so they react exactly
   * like a local run. Kept insert-only (a strict subset of the shared path) so
   * it cannot drift into a second, divergent notify path.
   */
  async insertSatelliteRun(props: {
    configId: string;
    systemId: string;
    environmentId: string | null;
    status: HealthCheckStatus;
    latencyMs?: number;
    result: Record<string, unknown>;
    sourceId: string;
    sourceLabel: string;
    executedAt: Date;
    idempotencyKey?: string;
  }): Promise<void> {
    const {
      configId,
      systemId,
      environmentId,
      status,
      latencyMs,
      sourceId,
      sourceLabel,
      executedAt,
      idempotencyKey,
    } = props;
    // Same lift as the shared post-run path: the run row never carries a raw
    // response; captures go to health_check_run_captures.
    const { result, captures } = liftRunCaptures(toStorableRecord(props.result));
    await this.db.transaction(async (tx) => {
      await settleFutureRuns({
        db: tx,
        configurationId: configId,
        systemId,
        environmentId,
      });
      const [inserted] = await tx
        .insert(healthCheckRuns)
        .values({
          configurationId: configId,
          systemId,
          status,
          latencyMs,
          result,
          sourceId,
          sourceLabel,
          environmentId,
          timestamp: executedAt,
          ...(idempotencyKey ? { idempotencyKey } : {}),
        })
        .returning({ id: healthCheckRuns.id });
      if (captures && inserted) {
        await storeRunCaptures({
          db: tx,
          runId: inserted.id,
          configurationId: configId,
          systemId,
          environmentId,
          sourceId,
          status,
          captures,
        });
      }
      await incrementHourlyAggregate({
        db: tx,
        systemId,
        configurationId: configId,
        status,
        latencyMs,
        runTimestamp: executedAt,
        result,
        collectorRegistry: this.collectorRegistry,
        sourceId,
        sourceLabel,
        environmentId,
      });
    });
  }
}

/**
 * The service every WRITE surface uses (the RPC router, GitOps, the shared
 * contributions and automation actions), wired with ALL of its dependencies so
 * the surfaces behave identically: platform notification defaults come from
 * `settings`, satellite assignments resolve system names and environments
 * through `catalogClient`, and config credentials go through `secrets`. Every
 * dependency is a required key, so a surface cannot silently drop one (the
 * GitOps path once ran without settings and the catalog client).
 */
export function createHealthCheckWriteService({
  database,
  registry,
  collectorRegistry,
  settings,
  catalogClient,
  secrets,
}: {
  database: Db;
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
  settings: SettingsService;
  catalogClient: CatalogClient;
  /** `undefined` only in tests that exercise no credential fields. */
  secrets: HealthCheckSecretsDeps | undefined;
}): HealthCheckService {
  return new HealthCheckService(
    database,
    registry,
    collectorRegistry,
    settings,
    catalogClient,
    secrets,
  );
}
