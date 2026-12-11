import { z } from "zod";
import {
  AssertionSetInputSchema,
  CollectorResultContractDtoSchema,
  ResourceIdSchema,
  field,
  type AssertionSet,
} from "@checkstack/common";
import {
  SatelliteRunResultSchema,
  SatelliteRunStatusSchema,
  SatelliteRunTimingsSchema,
} from "@checkstack/satellite-common";
import { StrategyCategorySchema } from "./strategy-category";

// --- API Request/Response Schemas (Zod) ---

export const HealthCheckStrategyDtoSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  description: z.string().optional(),
  category: StrategyCategorySchema,
  /**
   * Optional Markdown operator setup guide, rendered as a collapsible "Setup
   * guide" callout above the strategy config fields in the editor. Present only
   * for strategies that need host-side setup (e.g. a container runtime proxy).
   */
  setupInstructions: z.string().optional(),
  configSchema: z.record(z.string(), z.unknown()),
  /** JSON Schema for per-run result metadata (with chart annotations) */
  resultSchema: z.record(z.string(), z.unknown()).optional(),
  /** JSON Schema for aggregated result metadata (with chart annotations) */
  aggregatedResultSchema: z.record(z.string(), z.unknown()).optional(),
});

export type HealthCheckStrategyDto = z.infer<
  typeof HealthCheckStrategyDtoSchema
>;

/**
 * Collector DTO for frontend discovery.
 * ID is fully-qualified: `pluginId.collectorId` (e.g., `collector-hardware.cpu`)
 */
export const CollectorDtoSchema = z.object({
  /** Fully-qualified ID: pluginId.collectorId */
  id: z.string(),
  /** Human-readable name */
  displayName: z.string(),
  /** Optional description */
  description: z.string().optional(),
  /** JSON Schema for collector configuration */
  configSchema: z.record(z.string(), z.unknown()),
  /** JSON Schema for per-run result metadata (with chart annotations) */
  resultSchema: z.record(z.string(), z.unknown()),
  /** JSON Schema for aggregated result metadata (with chart annotations) */
  aggregatedResultSchema: z.record(z.string(), z.unknown()).optional(),
  /** Whether multiple instances of this collector are allowed per config */
  allowMultiple: z.boolean(),
  /**
   * The collector's result contract: assertable fields (labels, units,
   * kinds), default rules for a new check and the result viewer kind.
   */
  result: CollectorResultContractDtoSchema,
});

export type CollectorDto = z.infer<typeof CollectorDtoSchema>;

/**
 * A collector's assertion set (model v2): rules and All of / Any of / None of
 * groups, top level = All of. Authored ids are optional (assigned on save);
 * a legacy flat list of `{ field, operator, value }` still parses. See
 * `@checkstack/common` `assertions/model.ts`.
 */
export const CollectorAssertionsSchema = AssertionSetInputSchema;
export type CollectorAssertions = AssertionSet;

/**
 * A collector configuration entry within a health check.
 * Each entry includes a unique ID, the collector type ID, its config, and per-collector assertions.
 */
export const CollectorConfigEntrySchema = z.object({
  id: z
    .string()
    .max(100)
    .describe("Unique id of this collector instance (UUID)."),
  collectorId: z
    .string()
    .max(200)
    .describe(
      "Fully-qualified collector id, e.g. collector-hardware.cpu. List the available ids with the collectors read for the strategy.",
    ),
  config: z
    .record(z.string(), z.unknown())
    .describe("Collector-specific configuration (see the collector's config schema)."),
  assertions: CollectorAssertionsSchema.optional().describe(
    "Rules graded against the collector result: rules and groups { kind: group, mode: all|any|none, rules }, each with severity unhealthy|degraded and optional.",
  ),
});

export type CollectorConfigEntry = z.infer<typeof CollectorConfigEntrySchema>;

/** Input of `testNow`: a draft check plus where and for what to run it. */
export const TestNowInputSchema = z.object({
  strategyId: z.string().max(200).describe("Strategy id of the draft check."),
  config: z
    .record(z.string(), z.unknown())
    .describe("Draft strategy config (redacted secrets are restored server-side)."),
  collectors: z.array(CollectorConfigEntrySchema).max(50).optional(),
  existingConfigurationId: ResourceIdSchema.optional().describe(
    "When testing an edit of a saved check: its id, so stored secrets are merged.",
  ),
  systemId: ResourceIdSchema.optional().describe(
    "System to run for (its name and metadata reach templates).",
  ),
  environmentId: z
    .string()
    .max(100)
    .optional()
    .describe("Environment to run as; its catalog fields reach templates."),
  satelliteId: z
    .string()
    .max(100)
    .optional()
    .describe("Run from this satellite (location). Omit to run from the core."),
});
export type TestNowInput = z.infer<typeof TestNowInputSchema>;

export const HealthCheckConfigurationSchema = z.object({
  id: z.string(),
  name: z.string(),
  strategyId: z.string(),
  config: z.record(z.string(), z.unknown()),
  intervalSeconds: z.number(),
  /** Optional collector configurations */
  collectors: z.array(CollectorConfigEntrySchema).optional(),
  /** Whether this configuration is paused (execution skipped for all systems) */
  paused: z.boolean(),
  /**
   * READ-ONLY, populated only on REDACTED reads: which `x-secret` fields
   * actually have a stored value, so the editor shows the "a secret is stored"
   * hint / Clear affordance only where one truly exists (a redacted read
   * returns blank for both stored-inline and never-set secrets, which are
   * otherwise indistinguishable). `strategy` lists top-level strategy secret
   * keys; `collectors` maps a collector entry id to its populated secret keys.
   * Absent on writes and on non-redacted internal reads.
   */
  configuredSecrets: z
    .object({
      strategy: z.array(z.string()),
      collectors: z.record(z.string(), z.array(z.string())),
    })
    .optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type HealthCheckConfiguration = z.infer<
  typeof HealthCheckConfigurationSchema
>;

export const CreateHealthCheckConfigurationSchema = z.object({
  name: z.string().min(1).max(200).describe("Display name of the check."),
  strategyId: ResourceIdSchema
    .min(1)
    .max(200)
    .describe("Strategy id, e.g. healthcheck-http."),
  config: z
    .record(z.string(), z.unknown())
    .describe("Strategy configuration (see the strategy's config schema)."),
  // Bounded: a non-integer or out-of-range value previously reached the DB and
  // failed at insert (the column is a 32-bit int). 1 second .. 30 days.
  intervalSeconds: z
    .number()
    .int()
    .min(1)
    .max(2_592_000)
    .describe("Run interval in seconds (1 second to 30 days)."),
  collectors: z
    .array(CollectorConfigEntrySchema)
    .max(50)
    .optional()
    .describe("Optional collectors that extend the strategy."),
});

export type CreateHealthCheckConfiguration = z.infer<
  typeof CreateHealthCheckConfigurationSchema
>;

/**
 * Input for the `validateConfiguration` RPC: a proposed (not-yet-persisted)
 * health-check configuration. Reuses the create skeleton so the same
 * name/strategyId/config/intervalSeconds/collectors shape is validated at
 * propose time as is at apply time.
 */
export const ValidateConfigurationInputSchema =
  CreateHealthCheckConfigurationSchema;

export type ValidateConfigurationInput = z.infer<
  typeof ValidateConfigurationInputSchema
>;

/**
 * Result of `validateConfiguration`: `valid` plus a flat list of structured
 * issues. `path`s are dot-joinable for display, e.g. `config.url` or
 * `collectors.0.config.path`. Mirrors automation's `validateDefinition`
 * result so consumers (the AI propose tool, the UI) handle both identically.
 */
export const ValidateConfigurationResultSchema = z.object({
  valid: z.boolean(),
  errors: z.array(
    z.object({
      path: z.array(z.union([z.string(), z.number()])),
      message: z.string(),
    }),
  ),
});

export type ValidateConfigurationResult = z.infer<
  typeof ValidateConfigurationResultSchema
>;

export const UpdateHealthCheckConfigurationSchema =
  CreateHealthCheckConfigurationSchema.partial();

export type UpdateHealthCheckConfiguration = z.infer<
  typeof UpdateHealthCheckConfigurationSchema
>;

/**
 * Health check status enum - same as database enum.
 */
export const HealthCheckStatusSchema = SatelliteRunStatusSchema;

export type HealthCheckStatus = z.infer<typeof HealthCheckStatusSchema>;

/**
 * The status of a SYSTEM or of one of its checks, which - unlike a single run -
 * may have no signal at all.
 *
 * `unknown` means "not measured", and is deliberately NOT a run status: a run
 * that happened is always one of the three above, and the database enum stays
 * three-valued. It exists because absence of evidence was previously reported
 * as `healthy`, so a check that had never produced a run, or a system with no
 * checks at all, showed green everywhere - in the catalog, in a group rollup,
 * and as "operational" on a public status page. For a monitoring product that
 * is the worst possible default: the one state you must never invent is the
 * reassuring one.
 */
export const SystemHealthStatusSchema = z.enum([
  "healthy",
  "unhealthy",
  "degraded",
  "unknown",
]);

export type SystemHealthStatus = z.infer<typeof SystemHealthStatusSchema>;

/**
 * Structured, per-run transport timing breakdown.
 *
 * Every field is OPTIONAL and expressed in milliseconds. Each strategy
 * populates only the phases it can actually measure - never fabricate a phase
 * that was not observed. The transport-ordered network phases are:
 *
 * - `dnsMs`: DNS resolution (hostname -> IP).
 * - `connectMs`: TCP connection establishment (after DNS).
 * - `tlsMs`: TLS handshake (after TCP; https / secured transports only).
 * - `waitMs`: server processing / time-to-first-byte (after connect/TLS).
 * - `transferMs`: response body transfer (after first byte).
 *
 * `processingMs` is the catch-all for operation time on NON-HTTP transports
 * where the finer network phases do not apply (e.g. a DB query, a Redis
 * command, an SSH exec, a gRPC RPC). A strategy emits either the granular
 * network phases OR `processingMs`, or both (e.g. a DB emits `connectMs`
 * plus `processingMs`).
 *
 * The sum of present phases approximates total `latencyMs`; it is not
 * required to be exact (clock skew, untimed slivers), so the frontend never
 * relies on the sum equalling the total.
 */
export const RunTimingsSchema = SatelliteRunTimingsSchema;

export type RunTimings = z.infer<typeof RunTimingsSchema>;

/**
 * Ordered list of the known timing phase keys, in transport order. Used by the
 * frontend phase-builder so present phases render DNS -> connect -> TLS ->
 * wait -> transfer -> processing.
 */
export const RUN_TIMING_PHASE_ORDER: ReadonlyArray<keyof RunTimings> = [
  "dnsMs",
  "connectMs",
  "tlsMs",
  "waitMs",
  "transferMs",
  "processingMs",
] as const;

/**
 * Human labels for each timing phase, used by the frontend waterfall.
 */
export const RUN_TIMING_PHASE_LABELS: Record<keyof RunTimings, string> = {
  dnsMs: "DNS",
  connectMs: "Connect",
  tlsMs: "TLS",
  waitMs: "Wait",
  transferMs: "Transfer",
  processingMs: "Processing",
};

/**
 * Canonical shape for a single health check run result.
 * Both the local queue-executor and satellite agent MUST produce this shape
 * to ensure the frontend (auto-charts, history detail) renders correctly.
 */
export const HealthCheckRunResultSchema = SatelliteRunResultSchema;

export type HealthCheckRunResult = z.infer<typeof HealthCheckRunResultSchema>;

// --- State Threshold Schemas ---

/**
 * Consecutive mode: evaluates based on sequential identical results.
 * Good for stable systems where transient failures are rare.
 */
export const ConsecutiveThresholdsSchema = z.object({
  mode: z.literal("consecutive"),
  /** Minimum consecutive failures to transition to degraded */
  degraded: z.object({
    minFailureCount: z.number().int().min(1).default(2),
  }),
  /** Minimum consecutive failures to transition to unhealthy */
  unhealthy: z.object({
    minFailureCount: z.number().int().min(1).default(5),
  }),
});

export type ConsecutiveThresholds = z.infer<typeof ConsecutiveThresholdsSchema>;

/**
 * Window mode: evaluates based on failure count within a sliding window.
 * Better for flickering systems where failures are intermittent.
 */
export const WindowThresholdsSchema = z.object({
  mode: z.literal("window"),
  /** Number of recent runs to evaluate */
  windowSize: z.number().int().min(3).max(100).default(10),
  /** Minimum failures in window to transition to degraded */
  degraded: z.object({
    minFailureCount: z.number().int().min(1).default(3),
  }),
  /** Minimum failures in window to transition to unhealthy */
  unhealthy: z.object({
    minFailureCount: z.number().int().min(1).default(7),
  }),
});

export type WindowThresholds = z.infer<typeof WindowThresholdsSchema>;

/**
 * Discriminated union of threshold modes
 */
export const StateThresholdsSchema = z.discriminatedUnion("mode", [
  ConsecutiveThresholdsSchema,
  WindowThresholdsSchema,
]);

export type StateThresholds = z.infer<typeof StateThresholdsSchema>;

/**
 * Default thresholds for an assignment that sets none.
 */
export const DEFAULT_STATE_THRESHOLDS: StateThresholds = {
  mode: "consecutive",
  degraded: { minFailureCount: 2 },
  unhealthy: { minFailureCount: 5 },
};

// --- Recovery time ---

/** Lowest custom recovery time: 1 minute. */
export const MIN_RECOVERY_SECONDS = 60;
/** Highest custom recovery time: 24 hours. */
export const MAX_RECOVERY_SECONDS = 24 * 60 * 60;

/**
 * Per-assignment recovery time of a health-check problem, in seconds.
 * `null` (or omitted) = Automatic: about two runs, between 2 and 30 minutes.
 * A number is a custom time between 1 minute and 24 hours: how long the check
 * must stay healthy before its problem closes. Failing again inside that time
 * continues the same problem and notifies nobody.
 */
export const RecoverySecondsSchema = z
  .number()
  .int()
  .min(MIN_RECOVERY_SECONDS)
  .max(MAX_RECOVERY_SECONDS)
  .nullable()
  .describe(
    "Recovery time in seconds: how long the check must stay healthy before its problem closes (60 to 86400). null = Automatic (about two runs, between 2 and 30 minutes).",
  );

// --- Notification Policy ---

/**
 * Per-association notification preferences. All fields are evaluated
 * per (system, configuration) — different checks on the same system
 * are fully independent.
 *
 * The schema strips unknown keys (zod's default object behaviour), so
 * rows persisted before the legacy auto-incident fields were removed
 * (`autoOpenIncidentOnUnhealthy`, `useNotificationSuppression`,
 * `skipDuringMaintenance`, `sustainedUnhealthyTrigger`,
 * `autoCloseAfterMinutes`) parse cleanly — the dead keys are dropped.
 * Flapping thresholds also moved OUT of this policy onto the automation
 * engine's windowed-count gate (the `system_health_changed` trigger's
 * `window` block), so a persisted `flappingTrigger` key is likewise stripped
 * on read.
 */
export const NotificationPolicySchema = z.object({
  /**
   * When true, do not emit notifications for de-escalations (e.g.
   * `unhealthy → degraded`). Escalations and recoveries to `healthy`
   * still notify.
   */
  suppressDeEscalations: field
    .boolean({
      label: "Suppress de-escalation notifications",
      description:
        "Skips intermediate notifications such as unhealthy to degraded. Followers are still notified when the system gets worse or fully recovers.",
    })
    .default(false),
});

export type NotificationPolicy = z.infer<typeof NotificationPolicySchema>;

export const DEFAULT_NOTIFICATION_POLICY: NotificationPolicy = {
  suppressDeEscalations: false,
};

export const AssociateHealthCheckSchema = z.object({
  configurationId: z.string().uuid(),
  enabled: z.boolean().default(true),
  stateThresholds: StateThresholdsSchema.optional(),
  /** Recovery time in seconds; null/omitted = Automatic. */
  recoverySeconds: RecoverySecondsSchema.optional(),
  /** IDs of satellites assigned to execute this health check */
  satelliteIds: z.array(ResourceIdSchema).max(100).optional(),
  /**
   * Per-SATELLITE environment scoping, keyed by satellite id, so a prod
   * satellite can run only the prod environment instead of probing every
   * environment from a network it may have no route to.
   *
   * Absent key = that satellite runs every environment the assignment resolves
   * to (the default, and what every pre-existing assignment does). `[]` = one
   * env-less run on that satellite. Non-empty = those ids, INTERSECTED with the
   * assignment's own `environmentIds`: a satellite can narrow the assignment's
   * scope, never widen it.
   */
  satelliteEnvironmentIds: z
    .record(ResourceIdSchema, z.array(ResourceIdSchema).max(200).nullable())
    .optional(),
  /**
   * Per-assignment environment selector for per-environment fan-out.
   * `null`/omitted = all environments the system currently belongs to;
   * non-empty array = exactly those (intersected with current membership);
   * empty array `[]` = opt out (run once with no environment). `null` and
   * `[]` are semantically distinct.
   */
  environmentIds: z.array(ResourceIdSchema).max(200).nullable().optional(),
  /** Whether to also run this check locally on the core instance (default: true) */
  includeLocal: z.boolean().default(true),
  /** Per-association notification policy. Defaults applied when omitted. */
  notificationPolicy: NotificationPolicySchema.optional(),
});

export type AssociateHealthCheck = z.infer<typeof AssociateHealthCheckSchema>;

/**
 * Input for the atomic `createAndAssign` RPC. Creates a health-check
 * configuration AND immediately assigns it to a system in ONE transaction, so
 * the common 1-1 "this system gets one check" onboarding case can never leave a
 * dormant, unassigned check that runs nothing. Mirrors
 * {@link AssociateHealthCheckSchema}'s per-assignment options but omits
 * `configurationId` (the config is created by the same call). When `enabled`
 * (the default) the assignment is scheduled immediately, exactly like
 * `associateSystem`.
 */
export const CreateAndAssignHealthCheckSchema = z.object({
  /** The health-check configuration to create. */
  configuration: CreateHealthCheckConfigurationSchema,
  /** The system the new check is assigned to. */
  systemId: ResourceIdSchema,
  /** Whether the assignment is enabled (and scheduled) immediately. */
  enabled: z.boolean().default(true),
  stateThresholds: StateThresholdsSchema.optional(),
  /** Recovery time in seconds; null/omitted = Automatic. */
  recoverySeconds: RecoverySecondsSchema.optional(),
  /** IDs of satellites assigned to execute this health check. */
  satelliteIds: z.array(ResourceIdSchema).max(100).optional(),
  /**
   * Per-SATELLITE environment scoping, keyed by satellite id. Absent key = that
   * satellite runs every environment the assignment resolves to; `[]` = one
   * env-less run on it; non-empty = those ids, intersected with the
   * assignment's own set. See {@link AssociateHealthCheckSchema}.
   */
  satelliteEnvironmentIds: z
    .record(ResourceIdSchema, z.array(ResourceIdSchema).max(200).nullable())
    .optional(),
  /**
   * Per-assignment environment selector for per-environment fan-out.
   * `null`/omitted = all environments the system currently belongs to (the
   * default fan-out); non-empty array = exactly those; empty array `[]` = opt
   * out (run once with no environment). `null` and `[]` are semantically
   * distinct.
   */
  environmentIds: z.array(ResourceIdSchema).max(200).nullable().optional(),
  /** Whether to also run this check locally on the core instance (default: true). */
  includeLocal: z.boolean().default(true),
  /** Per-association notification policy. Defaults applied when omitted. */
  notificationPolicy: NotificationPolicySchema.optional(),
});

export type CreateAndAssignHealthCheck = z.infer<
  typeof CreateAndAssignHealthCheckSchema
>;

export const HealthCheckRunSchema = z.object({
  id: z.string(),
  configurationId: z.string(),
  systemId: z.string(),
  status: HealthCheckStatusSchema,
  result: z.record(z.string(), z.unknown()),
  timestamp: z.date(),
  latencyMs: z.number().optional(),
  /**
   * Environment this run executed for (per-environment fan-out). undefined =
   * env-less run (the opt-out / no-membership case).
   */
  environmentId: z.string().optional(),
  /** Source ID for result attribution (null = local core, UUID = satellite) */
  sourceId: z.string().optional(),
  /** Human-readable source label (e.g. "Local" or "EU West (eu-west-1)") */
  sourceLabel: z.string().optional(),
});

export type HealthCheckRun = z.infer<typeof HealthCheckRunSchema>;

/**
 * Public schema for health check runs without sensitive result data.
 * Used by public endpoints accessible to anonymous/authenticated users.
 */
export const HealthCheckRunPublicSchema = z.object({
  id: z.string(),
  configurationId: z.string(),
  systemId: z.string(),
  status: HealthCheckStatusSchema,
  timestamp: z.date(),
  latencyMs: z.number().optional(),
  /**
   * Environment this run executed for (per-environment fan-out). undefined =
   * env-less run (the opt-out / no-membership case).
   */
  environmentId: z.string().optional(),
  /** Source ID for result attribution (null = local core, UUID = satellite) */
  sourceId: z.string().optional(),
  /** Human-readable source label (e.g. "Local" or "EU West (eu-west-1)") */
  sourceLabel: z.string().optional(),
});

export type HealthCheckRunPublic = z.infer<typeof HealthCheckRunPublicSchema>;

// --- Retention Configuration ---

/**
 * Retention configuration for health check data.
 * Defines how long raw runs and aggregates are kept.
 */
export const RetentionConfigSchema = z.object({
  /** Days to keep raw run data before aggregating (default: 7) */
  rawRetentionDays: z.number().int().min(1).max(30).default(7),
  /** Days to keep hourly aggregates before rolling to daily (default: 30) */
  hourlyRetentionDays: z.number().int().min(7).max(90).default(30),
  /** Days to keep daily aggregates before deleting (default: 365) */
  dailyRetentionDays: z.number().int().min(30).max(1095).default(365),
});

export type RetentionConfig = z.infer<typeof RetentionConfigSchema>;

export const DEFAULT_RETENTION_CONFIG: RetentionConfig = {
  rawRetentionDays: 7,
  hourlyRetentionDays: 30,
  dailyRetentionDays: 365,
};

// --- Aggregated Bucket Schema ---

/**
 * Base schema for aggregated health check data buckets.
 * Contains core metrics only (no strategy-specific data).
 * Used by getAggregatedHistory endpoint (healthCheckStatusRead access).
 */
export const AggregatedBucketBaseSchema = z.object({
  bucketStart: z.date(),
  /** Actual end time of this bucket (may differ from start + interval for the last bucket) */
  bucketEnd: z.date(),
  /** Bucket interval in seconds (e.g., 7 for 7-second buckets) */
  bucketIntervalSeconds: z.number(),
  runCount: z.number(),
  healthyCount: z.number(),
  degradedCount: z.number(),
  unhealthyCount: z.number(),
  successRate: z.number(),
  avgLatencyMs: z.number().optional(),
  minLatencyMs: z.number().optional(),
  maxLatencyMs: z.number().optional(),
  p95LatencyMs: z.number().optional(),
});

export type AggregatedBucketBase = z.infer<typeof AggregatedBucketBaseSchema>;

/**
 * Extended schema with strategy-specific aggregated result.
 * Used by getDetailedAggregatedHistory endpoint (healthCheckDetailsRead access).
 */
export const AggregatedBucketSchema = AggregatedBucketBaseSchema.extend({
  aggregatedResult: z.record(z.string(), z.unknown()).optional(),
});

export type AggregatedBucket = z.infer<typeof AggregatedBucketSchema>;

/**
 * Compact run-statistics shape behind the `getRunStats` query (and the
 * `healthcheck.runStats` AI tool). Window totals + a small, capped bucket series
 * answering "how often / how much downtime / uptime over a period" WITHOUT
 * returning raw rows. Timestamps are ISO strings (not Date) so the shape stays
 * cheap and stable at the model boundary.
 */
export const RunStatsBucketSchema = z.object({
  start: z.string(),
  end: z.string(),
  runCount: z.number(),
  healthy: z.number(),
  degraded: z.number(),
  unhealthy: z.number(),
  /** Percent of runs healthy, 0-100. */
  uptimePct: z.number(),
  avgLatencyMs: z.number().optional(),
  p95LatencyMs: z.number().optional(),
});

export const RunStatsSchema = z.object({
  window: z.object({ start: z.string(), end: z.string() }),
  bucketIntervalSeconds: z.number(),
  total: z.object({
    runCount: z.number(),
    healthy: z.number(),
    degraded: z.number(),
    unhealthy: z.number(),
    uptimePct: z.number(),
    avgLatencyMs: z.number().optional(),
    minLatencyMs: z.number().optional(),
    maxLatencyMs: z.number().optional(),
    p95LatencyMs: z.number().optional(),
  }),
  buckets: z.array(RunStatsBucketSchema),
});

export type RunStats = z.infer<typeof RunStatsSchema>;
