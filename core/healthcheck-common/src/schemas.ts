import { z } from "zod";
import {
  AssertionSetInputSchema,
  CollectorResultContractDtoSchema,
  ResourceIdSchema,
  defineConfigRegistry,
  field,
  registryMetaDtoSchema,
  pluginIconSchema,
  registryConfig,
  partialUpdate,
  wholeValue,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import {
  SatelliteRunResultSchema,
  SatelliteRunStatusSchema,
  SatelliteRunTimingsSchema,
} from "@checkstack/satellite-common";
import {
  NotificationPolicySchema,
  RecoverySecondsSchema,
  StateThresholdsSchema,
} from "./schemas-assignment";
import { AssignmentDefaultsSchema, InheritableAssignmentFieldSchema } from "./assignment-defaults";
import { RunExplanationSchema } from "./run-explanation";

export * from "./schemas-assignment";
export * from "./assignment-defaults";

// --- API Request/Response Schemas (Zod) ---

/**
 * A starting point a strategy offers in the editor's "What to check" type
 * chips: a label plus the check items (collectors) a new check starts with.
 * Declared by the strategy plugin, never hard-coded in the frontend.
 */
export const StrategyTemplateDtoSchema = z.object({
  /** Unique within the strategy, e.g. "website". */
  id: z.string(),
  /** Sentence case, e.g. "Website or API". */
  label: z.string(),
  description: z.string().optional(),
  /** Lucide icon name. */
  icon: pluginIconSchema.optional(),
  /** The group it is listed under, when it is not the check type's own. */
  category: z.string().optional(),
  /** Resolved label of `category`. */
  categoryLabel: z.string().optional(),
  /** Ascending sort position of `category`. */
  categoryOrder: z.number().optional(),
  /** Position among the featured type chips (lower first); absent = only under "More types". */
  featured: z.number().optional(),
  /** Starting strategy config (merged over the schema defaults). */
  config: z.record(z.string(), z.unknown()).optional(),
  /** Check items the template starts with, by fully-qualified collector id. */
  collectors: z.array(
    z.object({
      collectorId: z.string(),
      config: z.record(z.string(), z.unknown()).optional(),
      /** Rules the item starts with, instead of the collector's default rules. */
      assertions: AssertionSetInputSchema.optional(),
    }),
  ),
});
export type StrategyTemplateDto = z.infer<typeof StrategyTemplateDtoSchema>;

/**
 * The shared registry metadata a strategy or collector can declare beyond its
 * label: documentation link, ordering, deprecation, stability, search terms and
 * capability flags. Every field is optional; a picker honors what is present
 * (a deprecated entry is no longer offered for NEW checks, stored checks keep
 * working).
 */
const registryExtrasShape = registryMetaDtoSchema.pick({
  docsUrl: true,
  order: true,
  deprecated: true,
  stability: true,
  since: true,
  keywords: true,
  capabilities: true,
}).shape;

export const HealthCheckStrategyDtoSchema = z.object({
  ...registryExtrasShape,
  id: z.string(),
  displayName: z.string(),
  description: z.string().optional(),
  /** Lucide icon name of the strategy. */
  icon: pluginIconSchema.optional(),
  /**
   * Open grouping id (a well-known one such as "networking", or a plugin's own).
   * Never a closed enum: the label and order below are what the picker renders.
   */
  category: z.string(),
  /** Resolved label of the category group. */
  categoryLabel: z.string(),
  /** Ascending sort position of the category group. */
  categoryOrder: z.number(),
  /**
   * Whether connecting alone tests something. `false`: a check without a check
   * item tests nothing, so the editor does not save a new one.
   */
  connectionIsTheCheck: z.boolean(),
  /**
   * When a check of this type changes status while neither the check nor its
   * system sets thresholds. Absent: the platform default.
   */
  defaultStateThresholds: StateThresholdsSchema.optional(),
  /** One thing such a check looks at, to follow "for example" ("a DNS record"). */
  example: z.string(),
  /** Starting points shown as type chips in the editor. */
  templates: z.array(StrategyTemplateDtoSchema).optional(),
  /**
   * Optional Markdown operator setup guide, rendered as a collapsible "Setup
   * guide" callout above the strategy config fields in the editor. Present only
   * for strategies that need host-side setup (e.g. a container runtime proxy).
   */
  setupInstructions: z.string().optional(),
  /**
   * Set when the node that served this list cannot run the strategy (a browser
   * check on a node without a browser): why, in words. Absent when it can.
   */
  unavailableReason: z.string().max(2000).optional(),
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
  ...registryExtrasShape,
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
  /** A check item of this kind without any rule is graded by `result.defaults`. */
  defaultRulesWhenUnruled: z.boolean().optional(),
});

export type CollectorDto = z.infer<typeof CollectorDtoSchema>;

/** The display names of installed definitions (see `getDefinitionNames`). */
export const DefinitionNamesSchema = z.object({
  /** Collector id -> its name and the label of each of its result fields. */
  collectors: z.record(
    z.string(),
    z.object({
      displayName: z.string(),
      /** Result field key -> label ("secondsSinceLastSample" -> "Time since last sample"). */
      fields: z.record(z.string(), z.string()),
    }),
  ),
  /** Strategy id -> its name. */
  strategies: z.record(z.string(), z.string()),
});
export type DefinitionNames = z.infer<typeof DefinitionNamesSchema>;

/**
 * A collector's assertion set (model v2): rules and All of / Any of / None of
 * groups, top level = All of. Authored ids are optional (assigned on save);
 * a legacy flat list of `{ field, operator, value }` still parses. See
 * `@checkstack/common` `assertions/model.ts`.
 */
export const CollectorAssertionsSchema = AssertionSetInputSchema;

/**
 * The check types and check items, whose configs the contract carries opaquely.
 * healthcheck-backend serves their schemas.
 */
export const healthCheckStrategyRegistry = defineConfigRegistry({
  plugin: pluginMetadata,
  id: "strategies",
  label: "Check type",
});
export const healthCheckCollectorRegistry = defineConfigRegistry({
  plugin: pluginMetadata,
  id: "collectors",
  label: "Check item",
});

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
  config: registryConfig({
    registry: healthCheckCollectorRegistry,
    typeKey: "collectorId",
    validatedByOwner: true,
  }).describe("Collector-specific configuration (see the collector's config schema)."),
  assertions: CollectorAssertionsSchema.optional().describe(
    "Rules graded against the collector result: rules and groups { kind: group, mode: all|any|none, rules }, each with severity unhealthy|degraded and optional.",
  ),
});

export type CollectorConfigEntry = z.infer<typeof CollectorConfigEntrySchema>;

/** Input of `testNow`: a draft check plus where and for what to run it. */
export const TestNowInputSchema = z.object({
  strategyId: z.string().max(200).describe("Strategy id of the draft check."),
  config: registryConfig({
    registry: healthCheckStrategyRegistry,
    typeKey: "strategyId",
    validatedByOwner: true,
  }).describe("Draft strategy config (redacted secrets are restored server-side)."),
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
  upToStep: z
    .object({
      collectorEntryId: z
        .string()
        .max(100)
        .describe("Id of the multi-step collector entry (e.g. an HTTP flow)."),
      stepId: z.string().max(100).describe("Last step to run; later steps are cut."),
    })
    .optional()
    .describe(
      "Run a multi-step collector only up to and including this step (\"Run up to this step\").",
    ),
});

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
  /** Settings every assigned system uses unless it overrides them. */
  assignmentDefaults: AssignmentDefaultsSchema.optional(),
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
  name: field.text({
    label: "Name",
    description: "Display name of the check.",
    placeholder: "Checkout",
    minLength: 1,
    maxLength: 200,
  }),
  strategyId: ResourceIdSchema
    .min(1)
    .max(200)
    .describe("Strategy id, e.g. healthcheck-http."),
  config: registryConfig({
    registry: healthCheckStrategyRegistry,
    typeKey: "strategyId",
    // An update may leave the strategy out: `{ id, body }` names the check.
    objectIdField: "id",
    validatedByOwner: true,
  }).describe("Strategy configuration (see the strategy's config schema)."),
  // Bounded: a non-integer or out-of-range value previously reached the DB and
  // failed at insert (the column is a 32-bit int). 1 second .. 30 days.
  intervalSeconds: field.duration({
    label: "How often",
    // The stored unit (seconds) is served by the duration hint (`storedAs`).
    description: "How often the check runs (1 second to 30 days).",
    storedAs: "s",
    integer: true,
    presets: ["30s", "1m", "5m", "15m", "1h"],
    min: "1s",
    max: "30d",
  }),
  collectors: z
    .array(CollectorConfigEntrySchema)
    .max(50)
    .optional()
    .describe("Optional collectors that extend the strategy."),
  // One value: an absent setting MEANS the platform default.
  assignmentDefaults: wholeValue(AssignmentDefaultsSchema).optional(),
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

/** An omitted field keeps its value. `assignmentDefaults` is one value. */
export const UpdateHealthCheckConfigurationSchema = partialUpdate(
  CreateHealthCheckConfigurationSchema,
);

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
  waitMs: "Waiting for the answer",
  transferMs: "Downloading",
  processingMs: "Processing",
};

/**
 * Canonical shape for a single health check run result.
 * Both the local queue-executor and satellite agent MUST produce this shape
 * to ensure the frontend (auto-charts, history detail) renders correctly.
 */
export const HealthCheckRunResultSchema = SatelliteRunResultSchema;

export type HealthCheckRunResult = z.infer<typeof HealthCheckRunResultSchema>;


export const AssociateHealthCheckSchema = z.object({
  configurationId: z.string().uuid(),
  /** Omitted: a new assignment is enabled, an existing one keeps its state. */
  enabled: z.boolean().optional(),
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
   * Omitted = unchanged (all environments for a new assignment);
   * `null` = all environments the system currently belongs to;
   * non-empty array = exactly those (intersected with current membership);
   * empty array `[]` = opt out (run once with no environment). `null` and
   * `[]` are semantically distinct.
   */
  environmentIds: z.array(ResourceIdSchema).max(200).nullable().optional(),
  /** Whether to also run this check locally on the core instance. Omitted = unchanged (true for a new assignment). */
  includeLocal: z.boolean().optional(),
  /** Per-association notification policy. An omitted field keeps its value. */
  notificationPolicy: partialUpdate(NotificationPolicySchema).optional(),
  /**
   * The settings that follow the check's `assignmentDefaults` instead of an
   * own value. Omitted: a new assignment inherits every setting this call
   * does not name, an existing one keeps what it inherited minus what this
   * call names. Values sent for an inherited setting are ignored.
   */
  inherit: z.array(InheritableAssignmentFieldSchema).max(6).optional(),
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
  /** Whether to also run this check locally on the core instance. Omitted = as the check's default says. */
  includeLocal: z.boolean().optional(),
  /** Per-association notification policy. Defaults applied when omitted. */
  notificationPolicy: NotificationPolicySchema.optional(),
  /**
   * The settings that follow the check's `assignmentDefaults` instead of an
   * own value. Omitted: a new assignment inherits every setting this call
   * does not name, an existing one keeps what it inherited minus what this
   * call names. Values sent for an inherited setting are ignored.
   */
  inherit: z.array(InheritableAssignmentFieldSchema).max(6).optional(),
});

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
  /**
   * Why the run ended as it did, in plain words: the headline, each check
   * item by its distinguishing name, every rule in field labels attributed
   * to its item. Derived on read from the stored result, the check's
   * collectors and their result contracts (`explainRun`).
   */
  explanation: RunExplanationSchema.optional(),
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
  /** Absent when the time is so old that only daily summaries are left. */
  p95LatencyMs: z.number().optional(),
});

export const RunStatsSchema = z.object({
  window: z.object({ start: z.string(), end: z.string() }),
  bucketIntervalSeconds: z.number(),
  /**
   * When the oldest counted run happened (or its hourly or daily summary
   * began). Later than the window's start: older history does not exist, so the
   * numbers cover less than was asked for. Absent without runs.
   */
  firstRunAt: z.string().optional(),
  total: z.object({
    runCount: z.number(),
    healthy: z.number(),
    degraded: z.number(),
    unhealthy: z.number(),
    uptimePct: z.number(),
    avgLatencyMs: z.number().optional(),
    minLatencyMs: z.number().optional(),
    maxLatencyMs: z.number().optional(),
    /** Absent when a part of the window is so old that only daily summaries are left. */
    p95LatencyMs: z.number().optional(),
  }),
  buckets: z.array(RunStatsBucketSchema),
});

export type RunStats = z.infer<typeof RunStatsSchema>;
