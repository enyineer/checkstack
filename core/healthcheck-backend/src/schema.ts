import {
  pgTable,
  pgEnum,
  text,
  jsonb,
  integer,
  boolean,
  uuid,
  timestamp,
  primaryKey,
  unique,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  StateThresholds,
  CollectorConfigEntry,
  NotificationPolicy,
  AssignmentDefaults,
  InheritableAssignmentField,
} from "@checkstack/healthcheck-common";
import type { VersionedRecord } from "@checkstack/common";

/**
 * Type alias for versioned state thresholds stored in the database.
 * Uses VersionedRecord generic base for migration support.
 */
export type VersionedStateThresholds = VersionedRecord<StateThresholds>;

/**
 * Health check status enum for type-safe status values.
 */
export const healthCheckStatusEnum = pgEnum("health_check_status", [
  "healthy",
  "unhealthy",
  "degraded",
]);

export type HealthCheckStatus =
  (typeof healthCheckStatusEnum.enumValues)[number];

export const healthCheckConfigurations = pgTable(
  "health_check_configurations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    strategyId: text("strategy_id").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    /** Collector configurations for this health check */
    collectors: jsonb("collectors").$type<CollectorConfigEntry[]>(),
    intervalSeconds: integer("interval_seconds").notNull(),
    isTemplate: boolean("is_template").default(false),
    /** Whether this configuration is paused (execution skipped for all systems) */
    paused: boolean("paused").default(false).notNull(),
    /**
     * Check-level assignment defaults: the thresholds, recovery time,
     * locations, environments, notification policy and retention every
     * assigned system uses unless it overrides them. NULL = platform defaults.
     * Read leniently through `AssignmentDefaultsSchema`.
     */
    assignmentDefaults:
      jsonb("assignment_defaults").$type<AssignmentDefaults>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    /**
     * True when the strategy config or a collector config mentions a secret
     * reference (`${{ secrets.NAME }}` or a `secretEnv` mapping). Generated, so
     * it can never drift from the config. The secret-usage contributor reads
     * only these rows (a partial index) instead of scanning every check.
     */
    referencesSecrets: boolean("references_secrets").generatedAlwaysAs(
      sql`(("config")::text LIKE '%secrets.%' OR ("config")::text LIKE '%secretEnv%' OR coalesce(("collectors")::text, '') LIKE '%secrets.%' OR coalesce(("collectors")::text, '') LIKE '%secretEnv%')`,
    ),
  },
  (t) => [
    index("health_check_configurations_references_secrets_idx")
      .on(t.id)
      .where(sql`${t.referencesSecrets}`),
  ],
);

/**
 * Retention configuration for health check data.
 * Defines how long raw runs and aggregates are kept.
 */
export interface RetentionConfig {
  /** Days to keep raw run data before aggregating (default: 7) */
  rawRetentionDays: number;
  /** Days to keep hourly aggregates before rolling to daily (default: 30) */
  hourlyRetentionDays: number;
  /** Days to keep daily aggregates before deleting (default: 365) */
  dailyRetentionDays: number;
}

export const DEFAULT_RETENTION_CONFIG: RetentionConfig = {
  rawRetentionDays: 7,
  hourlyRetentionDays: 30,
  dailyRetentionDays: 365,
};

export const systemHealthChecks = pgTable(
  "system_health_checks",
  {
    systemId: text("system_id").notNull(),
    configurationId: uuid("configuration_id")
      .notNull()
      .references(() => healthCheckConfigurations.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").default(true).notNull(),
    /**
     * State thresholds for evaluating health status.
     * Versioned to allow schema evolution without migrations for existing rows.
     */
    stateThresholds:
      jsonb("state_thresholds").$type<VersionedStateThresholds>(),
    /**
     * Recovery time of this assignment's problems, in seconds: how long the
     * check must stay healthy before its problem closes. NULL = Automatic
     * (about two runs, between 2 and 30 minutes). Replaces the former
     * `stateThresholds.healthy.minSuccessCount`, which never took effect.
     */
    recoverySeconds: integer("recovery_seconds"),
    /**
     * Retention configuration for this health check assignment.
     * Null means use default retention settings.
     */
    retentionConfig: jsonb("retention_config").$type<RetentionConfig>(),
    /**
     * IDs of satellites assigned to execute this health check.
     * When set, the check runs on these satellite nodes in addition to (or instead of) the core.
     */
    satelliteIds: jsonb("satellite_ids").$type<string[]>(),
    /**
     * Per-assignment environment selector for per-environment fan-out.
     *
     * Semantics (null vs [] are SEMANTICALLY DISTINCT here, unlike most
     * nullable jsonb in this schema):
     * - `null`  => all environments the system currently belongs to.
     * - `[]`    => opt out: run ONCE with no environment in context.
     * - non-empty => exactly those environment ids, intersected with the
     *   system's current membership (a removed env silently drops out).
     *
     * The service distinguishes `row.environmentIds === null` from
     * `length === 0`; jsonb stores both faithfully.
     */
    environmentIds: jsonb("environment_ids").$type<string[]>(),
    /**
     * Per-SATELLITE environment scoping, keyed by satellite id.
     *
     * Additive on top of `satelliteIds`, which still answers "which satellites
     * run this". This answers "and for which environments", so a prod satellite
     * can run only the prod environment instead of probing every environment
     * from a network it may have no route to.
     *
     * Semantics per entry, mirroring `environmentIds`:
     * - key ABSENT (or `null`) => that satellite runs every environment the
     *   assignment resolves to. This is the backfilled default, so existing
     *   rows keep behaving as they did.
     * - `[]`       => opt out: that satellite runs ONCE with no environment.
     * - non-empty  => exactly those ids, INTERSECTED with the assignment's own
     *   effective set - a satellite can never widen the assignment's scope,
     *   only narrow it.
     */
    satelliteEnvironmentIds:
      jsonb("satellite_environment_ids").$type<
        Record<string, string[] | null>
      >(),
    /**
     * Whether to also run this check locally on the core instance.
     * Defaults to true. Only relevant when satelliteIds is set.
     */
    includeLocal: boolean("include_local").default(true).notNull(),
    /**
     * Per-association notification policy. Null falls back to platform
     * defaults (no suppression).
     */
    notificationPolicy:
      jsonb("notification_policy").$type<NotificationPolicy>(),
    /**
     * The settings of this assignment that follow the check's
     * `assignmentDefaults` (the rest are explicit per-system overrides). The
     * row's own columns always hold the EFFECTIVE value; when the defaults
     * change, every inheriting row is rewritten in the same transaction.
     */
    inheritedFields: jsonb("inherited_fields")
      .$type<InheritableAssignmentField[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.systemId, t.configurationId] }),
    // Reverse lookup for getSystemIdsForConfiguration on config-change
    // recompute (WHERE configuration_id [AND enabled]). The PK leads with
    // system_id, so a config-scoped scan cannot use it.
    configEnabledIdx: index("system_health_checks_config_enabled_idx").on(
      t.configurationId,
      t.enabled,
    ),
  }),
);

/**
 * Records every *aggregate* health-status transition for a system
 * (e.g. healthy -> degraded -> unhealthy -> healthy). This table is
 * unconditional and covers ALL statuses, giving a reliable
 * "in current status since" timestamp for arbitrary statuses.
 *
 * The former `health_check_unhealthy_transitions` table (per-check,
 * unhealthy-only) was dropped: flapping is now counted in the automation
 * engine's `automation_window_events` log via the windowed-count gate on the
 * `system_health_changed` trigger, so healthcheck no longer keeps a separate
 * transition audit for flapping.
 *
 * One row is written per aggregate transition at the same point the
 * `systemHealthChanged` hook fires. `configurationId` is the check that
 * drove the transition (the just-ran check).
 *
 * Retention: pruned alongside raw runs, EXCEPT the single most-recent
 * row per system is always kept so "in status since" never blanks for
 * an active streak.
 */
export const healthCheckStateTransitions = pgTable(
  "health_check_state_transitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    systemId: text("system_id").notNull(),
    /** The check whose run drove this aggregate transition. */
    configurationId: uuid("configuration_id")
      .notNull()
      .references(() => healthCheckConfigurations.id, { onDelete: "cascade" }),
    /**
     * Environment this transition belongs to. null = a transition recorded
     * for an env-less run (the opt-out / no-membership case). Per-environment
     * transitions stay distinct so "in status since" is env-scoped.
     */
    environmentId: text("environment_id"),
    fromStatus: healthCheckStatusEnum("from_status"),
    toStatus: healthCheckStatusEnum("to_status").notNull(),
    transitionedAt: timestamp("transitioned_at").defaultNow().notNull(),
  },
  (t) => ({
    // Powers "most recent transition into status X for this system+env"
    // (WHERE system_id = ? AND environment_id = ? AND to_status = ?
    //  ORDER BY transitioned_at DESC).
    lookupIdx: index("health_check_state_transitions_lookup_idx").on(
      t.systemId,
      t.environmentId,
      t.toStatus,
      t.transitionedAt,
    ),
    // Powers the newest transition per environment of a system.
    systemRecentIdx: index(
      "health_check_state_transitions_system_recent_idx",
    ).on(t.systemId, t.environmentId, t.transitionedAt),
    // Reads across every environment of a system: the newest transition into a
    // status, the count in a window, and the activity feed.
    systemTimeIdx: index("health_check_state_transitions_system_time_idx").on(
      t.systemId,
      t.transitionedAt,
    ),
  }),
);

/**
 * The last `health` entity state whose change event was SENT, per entity (a
 * system, or one of its environments).
 *
 * The current state is always computed from the runs; this row only answers
 * "what do the event's consumers believe?". A change is found by comparing the
 * computed state with it, never with a second computation: runs are already
 * committed by the time a system is recomputed, so two computations agree and
 * the change would go unnoticed. The row moves only after the event was sent,
 * so an event that could not be sent is sent again by the next run.
 */
export const healthCheckAnnouncedStates = pgTable(
  "health_check_announced_states",
  {
    /** `<systemId>` or `<systemId>::<environmentId>` (the health entity id). */
    entityId: text("entity_id").primaryKey(),
    systemId: text("system_id").notNull(),
    state: jsonb("state").$type<Record<string, unknown>>().notNull(),
    announcedAt: timestamp("announced_at").defaultNow().notNull(),
  },
  (t) => ({
    systemIdx: index("health_check_announced_states_system_idx").on(t.systemId),
  }),
);

/**
 * The environments each system belonged to at the last successful catalog
 * read. The status of a system counts only these: runs of an environment the
 * system has left stay in the history but no longer speak for it. No row means
 * "not read yet", which filters nothing.
 */
export const healthCheckSystemEnvironments = pgTable(
  "health_check_system_environments",
  {
    systemId: text("system_id").primaryKey(),
    environmentIds: jsonb("environment_ids").$type<string[]>().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
);

export const healthCheckRuns = pgTable(
  "health_check_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    configurationId: uuid("configuration_id")
      .notNull()
      .references(() => healthCheckConfigurations.id, { onDelete: "cascade" }),
    systemId: text("system_id").notNull(),
    /**
     * Environment this run was executed for (per-environment fan-out).
     * null = ran with no environment (the opt-out / no-membership case,
     * which is exactly the pre-feature behavior). Nullable text, NOT a FK
     * to the catalog `environments` table (healthcheck and catalog are
     * separate plugins with separate Postgres schemas, mirroring how
     * `systemId` is a bare text with no FK to `systems`).
     */
    environmentId: text("environment_id"),
    status: healthCheckStatusEnum("status").notNull(),
    /** Execution duration in milliseconds */
    latencyMs: integer("latency_ms"),
    result: jsonb("result").$type<Record<string, unknown>>(),
    /**
     * Source identifier for result attribution.
     * null = local core execution, UUID = satellite ID.
     */
    sourceId: text("source_id"),
    /**
     * Human-readable source label for UI display.
     * e.g. "Local" or "EU West (eu-west-1)".
     */
    sourceLabel: text("source_label"),
    timestamp: timestamp("timestamp").defaultNow().notNull(),
    /**
     * Idempotency key of a run recorded by a push plugin (a received ping, a
     * missed call): a retry of the same logical run carries the same key and
     * is recognized instead of recorded twice. null for every pulled run.
     */
    idempotencyKey: text("idempotency_key"),
  },
  (t) => ({
    idempotencyKeyUq: uniqueIndex("health_check_runs_idempotency_key_uq")
      .on(t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    // The status read path reads the last N runs for a (system, check) slice
    // ordered by timestamp DESC. Without a supporting index every such read
    // sequential-scans the whole (multi-million-row) table and sorts. Postgres
    // scans a plain btree backward, so an ASC index serves ORDER BY ... DESC.
    //
    // Cross-environment newest-run read (WHERE system_id, configuration_id
    // ORDER BY timestamp DESC LIMIT n - the single hottest query) and the
    // retention DELETE (WHERE system_id, configuration_id AND timestamp < cutoff).
    checkRecentIdx: index("health_check_runs_check_recent_idx").on(
      t.systemId,
      t.configurationId,
      t.timestamp,
    ),
    // The status reads per slice, one (environment, source) pair: which slices
    // a check has, and the newest runs of each (`run-reads.ts`). `coalesce`
    // makes "no environment" and "core" values the index can jump over and
    // compare.
    sliceIdx: index("health_check_runs_slice_idx").on(
      t.systemId,
      t.configurationId,
      sql`coalesce(${t.environmentId}, '')`,
      sql`coalesce(${t.sourceId}, '')`,
      t.timestamp,
    ),
    // "Last successful run" of a slice. Without the predicate a check that has
    // failed for weeks is walked back run by run to find it.
    sliceHealthyIdx: index("health_check_runs_slice_healthy_idx")
      .on(
        t.systemId,
        t.configurationId,
        sql`coalesce(${t.environmentId}, '')`,
        sql`coalesce(${t.sourceId}, '')`,
        t.timestamp,
      )
      .where(sql`${t.status} = 'healthy'`),
    // Bulk heartbeat (getBulkSystemHeartbeat): WHERE system_id IN (...) AND
    // timestamp in a window, across every check. The two indexes above lead
    // with (system_id, configuration_id), so a cross-check window read would
    // scan each system's whole history without this one.
    systemTimeIdx: index("health_check_runs_system_time_idx").on(
      t.systemId,
      t.timestamp,
    ),
  }),
);

/**
 * The raw response of a run (HTTP body capped at 64 KiB with its real byte
 * count, masked headers, output streams), captured BEFORE ephemeral result
 * fields are stripped so the runs viewer can show what the server returned.
 *
 * Retention: one row per run, kept ONLY for failing (degraded / unhealthy)
 * runs and for the LAST healthy run per check x system x environment x
 * location (`source_id`). A newer healthy capture replaces the older one; a
 * failing run's capture lives exactly as long as its run (ON DELETE CASCADE,
 * so run retention governs it).
 */
export const healthCheckRunCaptures = pgTable(
  "health_check_run_captures",
  {
    runId: uuid("run_id")
      .primaryKey()
      .references(() => healthCheckRuns.id, { onDelete: "cascade" }),
    configurationId: uuid("configuration_id").notNull(),
    systemId: text("system_id").notNull(),
    environmentId: text("environment_id"),
    /** null = local core execution, otherwise the satellite id. */
    sourceId: text("source_id"),
    healthy: boolean("healthy").notNull(),
    /** Per collector storage key: `{ sections: CaptureSection[] }`. */
    captures: jsonb("captures").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    // "Last healthy capture" replacement and lookup per location slice.
    sliceIdx: index("health_check_run_captures_slice_idx").on(
      t.configurationId,
      t.systemId,
      t.environmentId,
      t.sourceId,
      t.healthy,
    ),
  }),
);

/**
 * Bucket size enum for aggregated data.
 */
export const bucketSizeEnum = pgEnum("bucket_size", ["hourly", "daily"]);

/**
 * Aggregated health check data for long-term storage.
 * Core metrics (counts, latency) are auto-calculated by platform.
 * Strategy-specific result is aggregated via strategy.aggregateResult().
 */
export const healthCheckAggregates = pgTable(
  "health_check_aggregates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    configurationId: uuid("configuration_id")
      .notNull()
      .references(() => healthCheckConfigurations.id, { onDelete: "cascade" }),
    systemId: text("system_id").notNull(),
    /**
     * Environment this bucket aggregates. null = env-less runs. Part of the
     * unique key so per-environment buckets stay separate.
     */
    environmentId: text("environment_id"),
    bucketStart: timestamp("bucket_start").notNull(),
    bucketSize: bucketSizeEnum("bucket_size").notNull(),

    // Core metrics - auto-calculated by platform
    runCount: integer("run_count").notNull(),
    healthyCount: integer("healthy_count").notNull(),
    degradedCount: integer("degraded_count").notNull(),
    unhealthyCount: integer("unhealthy_count").notNull(),
    /** Sum of all latencies in this bucket (for accurate averaging when combining) */
    latencySumMs: integer("latency_sum_ms"),
    /**
     * Runs that recorded a latency, the divisor of the average. null = not
     * recorded (see `latencySampleCount`).
     */
    latencyCount: integer("latency_count"),
    avgLatencyMs: integer("avg_latency_ms"),
    minLatencyMs: integer("min_latency_ms"),
    maxLatencyMs: integer("max_latency_ms"),
    p95LatencyMs: integer("p95_latency_ms"),

    // Strategy-specific aggregated result (versioned)
    aggregatedResult:
      jsonb("aggregated_result").$type<Record<string, unknown>>(),
    /** Serialized t-digest state for incremental p95 calculation */
    tdigestState: jsonb("tdigest_state").$type<number[]>(),
    /**
     * Source identifier for per-region aggregation.
     * null = local core execution, UUID = satellite ID.
     */
    sourceId: text("source_id"),
    /**
     * Human-readable source label for UI display.
     */
    sourceLabel: text("source_label"),
  },
  (t) => ({
    // Unique constraint includes environmentId (per-environment fan-out)
    // and sourceId (per-region aggregation). NULLS NOT DISTINCT ensures
    // env-less / local runs (environmentId / sourceId = NULL) correctly
    // conflict-match instead of creating duplicate rows per hour.
    bucketUnique: unique("health_check_aggregates_bucket_unique").on(
      t.configurationId,
      t.systemId,
      t.environmentId,
      t.bucketStart,
      t.bucketSize,
      t.sourceId,
    ).nullsNotDistinct(),
    // Health-state read with configuration_id absent (WHERE system_id,
    // bucket_size, bucket_start ...). The unique index leads with
    // configuration_id, so this query scans without a system-leading index.
    systemBucketIdx: index("health_check_aggregates_system_bucket_idx").on(
      t.systemId,
      t.bucketSize,
      t.bucketStart,
    ),
  }),
);

/** What a configuration change-log row records (see config-change-log.ts). */
export type ConfigChangeAction =
  | "created"
  | "updated"
  | "deleted"
  | "paused"
  | "resumed"
  | "assigned"
  | "unassigned";

/** Where a change came from: the API (UI, AI, automations) or GitOps. */
export type ConfigChangeSource = "api" | "gitops";

/** One field-level change. Values are rendered, truncated and secret-masked. */
export interface ConfigChangeEntry {
  path: string;
  before: string | null;
  after: string | null;
}

/**
 * Append-only change log of health-check configurations and assignments, the
 * health-check half of the system hub's "recent changes". No FK to the
 * configuration: a deletion stays in the history. Pruned by retention.
 */
export const healthCheckConfigChanges = pgTable(
  "health_check_config_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    configurationId: uuid("configuration_id").notNull(),
    /** Name at the time of the change (survives rename and deletion). */
    configurationName: text("configuration_name").notNull(),
    /** Set for assignment changes (assigned / unassigned). */
    systemId: text("system_id"),
    action: text("action").$type<ConfigChangeAction>().notNull(),
    source: text("source").$type<ConfigChangeSource>().notNull(),
    /** Display name of who made the change; null when unknown. */
    actor: text("actor"),
    changes: jsonb("changes").$type<ConfigChangeEntry[]>().notNull().default([]),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    configCreatedIdx: index("health_check_config_changes_config_created_idx").on(
      t.configurationId,
      t.createdAt,
    ),
    systemCreatedIdx: index("health_check_config_changes_system_created_idx").on(
      t.systemId,
      t.createdAt,
    ),
    createdIdx: index("health_check_config_changes_created_idx").on(t.createdAt),
  }),
);
