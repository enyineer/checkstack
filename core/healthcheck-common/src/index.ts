export {
  HEALTHCHECK_SECRET_MARKER_PREFIX,
  healthcheckSecretMarker,
  isHealthcheckSecretMarker,
} from "./config-secret-markers";
export {
  ASSERTIONS_AGG_KEY,
  AssertionCountsSchema,
  type AssertionKeyParts,
  type AssertionOutcome,
  AssertionOutcomeSchema,
  type BucketAssertionStats,
  BucketAssertionStatsSchema,
  type CollectorVerdictRecord,
  CollectorVerdictRecordSchema,
  computeAssertionKey,
  foldOutcomesIntoStats,
  mergeAssertionStats,
  parseAssertionKey,
  readAssertionStats,
  truncateActual,
} from "./assertion-analytics";
export * from "./access";
export * from "./capabilities";
export {
  type AggregatedBucket,
  type AggregatedBucketBase,
  AggregatedBucketBaseSchema,
  AggregatedBucketSchema,
  type AssignmentDefaults,
  AssignmentDefaultsSchema,
  type AssignmentValues,
  type AssociateHealthCheck,
  AssociateHealthCheckSchema,
  CollectorAssertionsSchema,
  type CollectorConfigEntry,
  CollectorConfigEntrySchema,
  type CollectorDto,
  CollectorDtoSchema,
  type ConsecutiveThresholds,
  ConsecutiveThresholdsSchema,
  CreateAndAssignHealthCheckSchema,
  type CreateHealthCheckConfiguration,
  CreateHealthCheckConfigurationSchema,
  DEFAULT_NOTIFICATION_POLICY,
  DEFAULT_RETENTION_CONFIG,
  DEFAULT_STATE_THRESHOLDS,
  MAX_CONSECUTIVE_FAILURE_COUNT,
  evaluatedRunCount,
  resolveStateThresholds,
  stateThresholdProblems,
  type StateThresholdProblem,
  type DefinitionNames,
  DefinitionNamesSchema,
  type HealthCheckConfiguration,
  HealthCheckConfigurationSchema,
  type HealthCheckRun,
  type HealthCheckRunPublic,
  HealthCheckRunPublicSchema,
  type HealthCheckRunResult,
  HealthCheckRunResultSchema,
  HealthCheckRunSchema,
  type HealthCheckStatus,
  HealthCheckStatusSchema,
  type HealthCheckStrategyDto,
  HealthCheckStrategyDtoSchema,
  INHERITABLE_ASSIGNMENT_FIELDS,
  INHERITABLE_FIELD_LABELS,
  type InheritableAssignmentField,
  InheritableAssignmentFieldSchema,
  MAX_RECOVERY_SECONDS,
  MIN_RECOVERY_SECONDS,
  type NotificationPolicy,
  NotificationPolicySchema,
  PLATFORM_ASSIGNMENT_VALUES,
  type ProvidedAssignmentSettings,
  RecoverySecondsSchema,
  type RetentionConfig,
  RetentionConfigSchema,
  type RunStats,
  RunStatsBucketSchema,
  RunStatsSchema,
  type StateThresholds,
  StateThresholdsSchema,
  type StrategyTemplateDto,
  StrategyTemplateDtoSchema,
  type SystemHealthStatus,
  SystemHealthStatusSchema,
  TestNowInputSchema,
  type UpdateHealthCheckConfiguration,
  UpdateHealthCheckConfigurationSchema,
  type ValidateConfigurationInput,
  ValidateConfigurationInputSchema,
  ValidateConfigurationResultSchema,
  type WindowThresholds,
  WindowThresholdsSchema,
  applyInheritedValues,
  providedFields,
  readInheritedFields,
  resolveInheritedFields,
  valuesFromDefaults,
  healthCheckCollectorRegistry,
  healthCheckStrategyRegistry,
} from "./schemas";
export * from "./editor-forms";
export {
  type DescribeDraftInput,
  type SentenceRule,
  describeAssertionSet,
  describeHealthCheckDraft,
  describeRule,
  describeThresholds,
} from "./draft-summary";
export {
  type BuiltInDefaultLine,
  builtInHealthCheckDefaults,
} from "./platform-defaults";
export * from "./notification-defaults-settings";
export * from "./settings";
export * from "./zod-health-result";
export * from "./tls-session-fields";
export * from "./check-item-grade";
export * from "./sensitive-headers";
export * from "./check-type-label";
export * from "./step-time";
export {
  CAPTURE_IMAGES_MAX_BYTES,
  CAPTURE_IMAGES_MAX_COUNT,
  IMAGE_OMISSION_MESSAGE_MAX,
  IMAGE_OMISSION_REASONS,
  type ImageOmission,
  type ImageOmissionReason,
  ImageOmissionReasonSchema,
  ImageOmissionSchema,
} from "./capture-images";
export {
  type CaptureSection,
  CaptureSectionSchema,
  type CollectorCapture,
  CollectorCaptureSchema,
  type EnvelopeCollectorInfo,
  type RunCaptures,
  RunCapturesSchema,
  captureSectionId,
  collectorSectionId,
  runToResultEnvelope,
  visibleCollectorFields,
} from "./run-envelope";
export {
  type ResultFieldWords,
  ResultFieldWordsSchema,
  type RunExplanation,
  type RunExplanationItem,
  RunExplanationItemSchema,
  type RunExplanationRule,
  RunExplanationRuleSchema,
  RunExplanationSchema,
  REASON_NOT_SAVED,
  UNKNOWN_ITEM_LABEL,
  explainRun,
  itemErrorText,
  resultFieldName,
  storedCollectorEntries,
  storedRuleText,
} from "./run-explanation";
export { transportCause } from "./transport-words";
export {
  SQL_RESULT_GRID_MAX_ROWS,
  type TlsChainEntry,
  dnsRecordsViewer,
  serializeSqlRows,
  sqlResultGridViewer,
  tlsCertificateChainViewer,
} from "./result-viewers";
export {
  StrategyCategory,
  type StrategyCategoryDescription,
  type StrategyCategoryId,
  describeStrategyCategory,
} from "./strategy-category";
export * from "./slots";
export {
  HealthCheckDiagramSlot,
  type HealthCheckDiagramSlotContext,
  type TypedAggregatedBucket,
  defineDiagramExtension,
} from "./diagram-slot";
export * from "./run-trace-ids";
export * from "./run-queue";
export * from "./health-window";
export {
  type EnvironmentSelector,
  selectorIncludesEnvironment,
} from "./environment-slices";
export {
  type RunSliceKey,
  type SourceSelector,
  isSourceSliceEffective,
  runSliceKeyOf,
  runsLocally,
  selectEffectiveRunSlices,
  sourceCoversEnvironment,
} from "./run-slices";
export {
  type GetBulkSystemHeartbeatInput,
  GetBulkSystemHeartbeatInputSchema,
  GetBulkSystemHeartbeatOutputSchema,
  type HeartbeatBucket,
  HeartbeatBucketSchema,
  type HeartbeatStatus,
  HeartbeatStatusSchema,
  MAX_HEARTBEAT_BUCKETS,
  MAX_HEARTBEAT_SYSTEMS,
  MIN_HEARTBEAT_BUCKETS,
} from "./heartbeat";
export * from "./problems";
export * from "./status-page-widgets";

// --- DTOs for API Responses ---
//
// `HealthCheckStrategyDto` and `CollectorDto` are the single source of truth in
// `./schemas` (inferred from their Zod schemas) and re-exported above.

import { SystemHealthStatusSchema } from "./schemas";

// `HealthCheckConfiguration` is inferred from `HealthCheckConfigurationSchema`
// in `./schemas` (re-exported above) - one source of truth for the shape.

// HealthCheckRun and HealthCheckStatus types are now exported from ./schemas

export * from "./rpc-contract";
export type {
  HealthcheckSignalStatuses,
} from "./system-signals";
export * from "./plugin-metadata";
export * from "./notifications";
export {
  healthcheckRoutes,
  healthcheckLegacyRedirects,
  healthChecksIndexLegacyTarget,
} from "./routes";

// =============================================================================
// REALTIME SIGNALS
// =============================================================================

import { createSignal } from "@checkstack/signal-common";
import { healthCheckAccess } from "./access";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Broadcast when a health check run completes.
 * Frontend components listening to this signal can update live activity feeds.
 */
export const HEALTH_CHECK_RUN_COMPLETED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: healthCheckAccess.status,
  id: "run.completed",
  scope: "plugin",
  payloadSchema: z.object({
    systemId: z.string(),
    systemName: z.string(),
    configurationId: z.string(),
    configurationName: z.string(),
    status: z.enum(["healthy", "degraded", "unhealthy"]),
    latencyMs: z.number().optional(),
    /**
     * The environment this run was fanned out to, when the run was
     * environment-scoped. Both are omitted for env-less runs (no membership /
     * opt-out), so non-environment-scoped runs are byte-for-byte unchanged.
     */
    environmentId: z.string().optional(),
    environmentName: z.string().optional(),
  }),
});

/**
 * Broadcast when a system's overall health status transitions.
 * Only fires on actual status changes (e.g. healthy → degraded, unhealthy → healthy),
 * NOT on every individual health check run. Use this for coarse-grained reactivity
 * like dashboard badges and dependency map node statuses.
 */
export const SYSTEM_STATUS_CHANGED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: healthCheckAccess.status,
  id: "system.status_changed",
  scope: "plugin",
  payloadSchema: z.object({
    systemId: z.string(),
    /**
     * Either side may be `unknown`: a system whose checks have never run has no
     * measured status, so its first result is a genuine `unknown -> healthy`
     * transition that consumers should see. A RUN's own status is never
     * `unknown` - see `run.completed` above.
     */
    previousStatus: SystemHealthStatusSchema,
    newStatus: SystemHealthStatusSchema,
  }),
});

/**
 * Broadcast when the executor FAILED to resolve a system's environments from
 * the catalog at run time and DEGRADED to a single env-less run (fail-open).
 *
 * This is the durable-misconfig / catalog-outage observability signal: a
 * `logger.warn` alone is easy to miss, so this counter-style signal makes the
 * degradation observable (dashboards / alerts can count it). The check still
 * runs (env-less) — this signals that per-environment fan-out was skipped for
 * this tick, NOT that the check failed.
 */
export const ENVIRONMENT_RESOLUTION_FAILED = createSignal({
  plugin: pluginMetadata,
  id: "environment.resolution_failed",
  scope: "plugin",
  payloadSchema: z.object({
    systemId: z.string(),
    configurationId: z.string(),
    /** The error message that caused the fall-back to an env-less run. */
    error: z.string(),
  }),
});

/**
 * Broadcast whenever a health-check CONFIGURATION or its system ASSIGNMENTS
 * change (create/update/delete/pause/resume, associate/disassociate,
 * create-and-assign) - by ANY path: the UI, the AI assistant (which mutates on
 * the backend, so no frontend mutation runs), GitOps reconcile, or another
 * pod/user. The run-time executor already broadcasts run/status signals, but a
 * freshly created or edited check produces no run for up to an interval, so
 * without this an out-of-band config/assignment change would not reach an open
 * Health Checks list until the first run. The frontend signal auto-invalidator
 * refreshes the `[[healthcheck]]` react-query cache from it.
 */
export const HEALTHCHECK_CONFIG_CHANGED = createSignal({
  plugin: pluginMetadata,
  id: "config.changed",
  scope: "plugin",
  payloadSchema: z.object({
    /** What changed: a check configuration or a system assignment. */
    entity: z.enum(["configuration", "assignment"]),
    action: z.enum(["created", "updated", "deleted"]),
    /** The affected configuration id, when applicable. */
    configurationId: z.string().optional(),
    /** The affected system id, for assignment changes. */
    systemId: z.string().optional(),
  }),
});
export {
  projectRunHistoryForModel,
} from "./ai-projections";
export * from "./dashboard-data-sources";
export {
  type HealthStatusInput,
  buildHealthStatusFrame,
  describeStatusQuery,
} from "./health-status-frame";
export {
  type CheckBuckets,
  type CheckRef,
  HEALTH_METRIC_LABELS,
  type MetricBucket,
  buildMetricsFrame,
  clampTargetPoints,
  describeMetricsQuery,
  resolveTargetChecks,
} from "./health-metrics-frame";
export * from "./status-kind";
export * from "./tour";
export * from "./ai-tools";
export * from "./draft-issues";
export * from "./editor-slots";
export * from "./use-strategy-schemas";
export * from "./collector-editor-host";
export * from "./storable-json";
