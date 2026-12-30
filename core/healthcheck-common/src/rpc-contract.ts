import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  createClientDefinition,
  proc,
  ResourceIdSchema,
  ResultEnvelopeSchema,
  partialUpdate,
} from "@checkstack/common";
import { RunCapturesSchema } from "./run-envelope";
import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { testNowNeedsConfirmation } from "./test-now-confirmation";
import { projectRunHistoryForModel } from "./ai-projections";
import { healthCheckAccess, healthCheckResourceTypes } from "./access";
import { notificationDefaultsSettings } from "./notification-defaults-settings";
import {
  HealthCheckStrategyDtoSchema,
  CollectorDtoSchema,
  DefinitionNamesSchema,
  HealthCheckConfigurationSchema,
  CreateHealthCheckConfigurationSchema,
  UpdateHealthCheckConfigurationSchema,
  ValidateConfigurationInputSchema,
  ValidateConfigurationResultSchema,
  AssociateHealthCheckSchema,
  CreateAndAssignHealthCheckSchema,
  HealthCheckRunSchema,
  HealthCheckRunPublicSchema,
  HealthCheckStatusSchema,
  SystemHealthStatusSchema,
  StateThresholdsSchema,
  RetentionConfigSchema,
  AggregatedBucketBaseSchema,
  AggregatedBucketSchema,
  RunStatsSchema,
  NotificationPolicySchema,
  RecoverySecondsSchema,
  TestNowInputSchema,
  InheritableAssignmentFieldSchema,
} from "./schemas";
import {
  GetBulkSystemHeartbeatInputSchema,
  GetBulkSystemHeartbeatOutputSchema,
} from "./heartbeat";
import { healthcheckAiTools } from "./ai-tools";

// --- Response Schemas for Evaluated Status ---

/**
 * One independently-evaluated run stream of a check: an (environment, source)
 * pair. Both dimensions key the slice because both interleave in the runs
 * table - see `run-slices.ts` for why collapsing either one masks a genuinely
 * failing stream.
 */
const SystemCheckSliceStatusSchema = z.object({
  /** `null` for the env-less slice. */
  environmentId: z.string().nullable(),
  /** `null` for the local core; a satellite id otherwise. */
  sourceId: z.string().nullable(),
  /** The source's display name as recorded on its runs, when it had one. */
  sourceLabel: z.string().optional(),
  status: SystemHealthStatusSchema,
  runsConsidered: z.number(),
  lastRunAt: z.date().optional(),
});

export type SystemCheckSliceStatus = z.infer<
  typeof SystemCheckSliceStatusSchema
>;

const SystemCheckStatusSchema = z.object({
  configurationId: z.string(),
  configurationName: z.string(),
  /** `unknown` when this check has produced no runs to evaluate. */
  status: SystemHealthStatusSchema,
  runsConsidered: z.number(),
  lastRunAt: z.date().optional(),
  /**
   * Number of slices this check CURRENTLY fans out to. A slice is one
   * (environment, source) pair - one environment as probed from one location
   * (the local core, or a satellite). A check with no environments and no
   * satellites is a single slice, so this is always >= 1. Dashboards sum this
   * across checks to report the honest denominator: a 1-check/3-env system
   * contributes 3, not 1. A pinned-environment view still counts its sources
   * separately.
   */
  sliceCount: z.number(),
  /**
   * How many of this check's {@link sliceCount} slices are currently
   * non-healthy. Dashboards sum this across checks for the numerator of
   * "X of Y checks failing".
   */
  failingSliceCount: z.number(),
  /**
   * The per-slice breakdown behind `status`, so a UI can name the location that
   * is failing instead of showing one combined verdict - a check that is green
   * locally but red from a satellite is a different situation from one that is
   * red everywhere. Empty when the check has produced no runs at all.
   */
  slices: z.array(SystemCheckSliceStatusSchema),
});

/**
 * A non-health-check contributor that raised a system's derived status (via
 * worst-wins). Currently only active incidents contribute an override; the
 * shape is kept source-agnostic (`source`/`sourceId`) so health-common stays
 * decoupled from the contributing plugin. When present, `status` is the exact
 * status that contributor forced; the top-level `status` may still be worse if
 * a health check reported something worse.
 */
const SystemHealthOverrideSchema = z.object({
  status: HealthCheckStatusSchema,
  /** Contributor kind, e.g. "incident". */
  source: z.string(),
  /** Human-readable reason, e.g. the incident title. */
  reason: z.string(),
  /** Opaque id of the contributing record, e.g. the incident id (for linking). */
  sourceId: z.string().optional(),
});
export type SystemHealthOverride = z.infer<typeof SystemHealthOverrideSchema>;

const SystemHealthStatusResponseSchema = z.object({
  /**
   * `unknown` when NO check contributed a signal - the system has no enabled
   * checks, or none of them has ever run. Never invented as `healthy`.
   */
  status: SystemHealthStatusSchema,
  evaluatedAt: z.date(),
  checkStatuses: z.array(SystemCheckStatusSchema),
  /**
   * The worst active override contributing to `status`, or `null`/absent when
   * no non-health-check contributor raised it. Surfaced so UIs can explain WHY
   * a system reads unhealthy when its checks look fine (e.g. "Forced by
   * incident: <title>").
   */
  override: SystemHealthOverrideSchema.nullable().optional(),
});

export type SystemHealthStatusResponse = z.infer<
  typeof SystemHealthStatusResponseSchema
>;

/**
 * Live health-state snapshot used by the automation sensing layer.
 * Service-typed (backend-to-backend). `inStatusSince` is null when no
 * transition has been recorded; `inStatusForMs` is 0 in that case.
 */
const HealthStateSchema = z.object({
  /** `unknown` when nothing has been measured yet. */
  status: SystemHealthStatusSchema,
  inStatusSince: z.date().nullable(),
  inStatusForMs: z.number(),
  latencyMs: z.number().optional(),
  avgLatencyMs: z.number().optional(),
  p95LatencyMs: z.number().optional(),
  successRate: z.number().optional(),
  lastRunAt: z.date().optional(),
  inMaintenance: z.boolean(),
  /** Count of aggregate status transitions in the trailing window (flapping). */
  transitionsInWindow: z.number(),
  /** The window (minutes) `transitionsInWindow` was counted over. */
  transitionWindowMinutes: z.number(),
  evaluatedAt: z.date(),
});

export type HealthStateResponse = z.infer<typeof HealthStateSchema>;

// --- Collector script testing (in-UI) ---

/**
 * Curated check/system/environment metadata a collector script reads. Every
 * part is optional so a partial sample still runs. Mirrors the real run's
 * `CollectorRunContext`: `system.metadata` (the system's custom fields) and
 * `environment` (id, name, custom `fields`) reach the TypeScript `context`
 * and the shell `CHECKSTACK_SYSTEM_*` / `CHECKSTACK_ENV_*` variables.
 */
export const CollectorTestRunContextSchema = z.object({
  check: z
    .object({
      id: ResourceIdSchema,
      name: z.string().max(255),
      intervalSeconds: z.number().int().min(1).max(31_536_000),
    })
    .optional(),
  system: z
    .object({
      id: ResourceIdSchema,
      name: z.string().max(255),
      metadata: z.record(z.string().max(200), z.unknown()).optional(),
    })
    .optional(),
  environment: z
    .object({
      id: ResourceIdSchema,
      name: z.string().max(255),
      fields: z.record(z.string().max(200), z.unknown()),
    })
    .optional(),
});
export type CollectorTestRunContextDto = z.infer<
  typeof CollectorTestRunContextSchema
>;

export const CollectorScriptTestInputSchema = z.object({
  kind: z.enum(["typescript", "shell"]),
  script: z.string().max(200_000),
  config: z.record(z.string(), z.unknown()).optional(),
  env: z.record(z.string().max(200), z.string().max(10_000)).optional(),
  /**
   * The collector's declared secret -> env mapping. The test panel NEVER
   * resolves real secret values: each declared env var gets a
   * `__SECRET_<NAME>__` placeholder by default, or the user override below
   * (decision 4).
   */
  secretEnv: z.record(z.string().max(200), z.string().max(10_000)).optional(),
  /** User-supplied per-secret-NAME override values, masked out of the result. */
  secretOverrides: z.record(z.string().max(200), z.string().max(10_000)).optional(),
  workingDirectory: z.string().max(1000).optional(),
  runContext: CollectorTestRunContextSchema.optional(),
  timeoutMs: z.number().int().min(100).max(300_000).default(30_000),
});

export const CollectorScriptTestResultSchema = z.object({
  result: z.unknown().optional(),
  stdout: z.string(),
  stderr: z.string(),
  exitCode: z.number().int().optional(),
  durationMs: z.number().int().nonnegative(),
  timedOut: z.boolean(),
  error: z.string().optional(),
});

/** Max systems one bulk read accepts. */
export const MAX_BULK_SYSTEM_IDS = 1000;

// Health Check RPC Contract using oRPC's contract-first pattern
/**
 * The handler-enforced rule of the cross-cutting status run reads
 * (`getHistory`, `getRunStats`); exactly what `status-run-scope.test.ts` pins.
 */
const STATUS_RUN_ACCESS_NOTE = {
  summary:
    "requires the healthcheck.status rule globally or a team grant on a system " +
    "or health check (otherwise 403). With systemId: the status rule or a team " +
    "grant on that system, and read access to the system. Rows: a status-rule " +
    "holder sees runs of readable systems whose check is not team-private " +
    "without a grant; a team-grant holder sees runs of systems they hold a " +
    "grant on, or of checks they hold a grant on (on a readable system).",
};

export const healthCheckContract = {
  // ==========================================================================
  // STRATEGY MANAGEMENT (userType: "authenticated" with read access)
  // ==========================================================================

  getStrategies: proc({
    docs: {
      summary: "List the health-check strategy types (for the editor)",
      description: "Editor utility, readable by any team-scoped health-check manager. Agents use `healthcheck.listCapabilities`.",
    },
    ai: { handTool: healthcheckAiTools.listCapabilities },
    operationType: "query",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.read],
    // Editor utility: lists all strategy types. No config/system instance to
    // scope on, but a team-scoped healthcheck manager (a grant on any check, or
    // create-capability) needs it to render the editor - so gate by ANY grant of
    // the healthcheck type, not the global rule alone.
    instanceAccess: { by: "type" },
  }).output(z.array(HealthCheckStrategyDtoSchema)),

  getCollectors: proc({
    docs: {
      summary: "List the collectors available for a strategy (for the editor)",
      description: "Editor utility, readable by any team-scoped health-check manager. Agents use `healthcheck.listCapabilities`.",
    },
    ai: { handTool: healthcheckAiTools.listCapabilities },
    operationType: "query",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.read],
    // Editor utility: lists collectors for a strategy type. Same reasoning as
    // getStrategies - reachable by any team-scoped healthcheck manager.
    instanceAccess: { by: "type" },
  })
    .input(z.object({ strategyId: ResourceIdSchema }))
    .output(z.array(CollectorDtoSchema)),

  /**
   * The names of health-check definitions by id, for every screen that has to
   * show a collector, a check type or a result field it only knows by id (a
   * problem, a run, a notification). Names are display text, not config: no
   * management right is needed, so a viewer of a problem can read them.
   */
  getDefinitionNames: proc({
    docs: {
      summary: "Look up the display names of collectors, check types and result fields by id",
      description:
        "Display names only (never config or schema). An id that is not installed is simply absent from the answer.",
      idempotent: true,
    },
    ai: {
      exclude:
        "Display-name lookup for the UI. Agents already get names from healthcheck.listCapabilities and the run explanation.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [],
    accessNote: {
      summary:
        "Open to any signed-in user: it returns display names of installed definitions only, never a check's configuration.",
    },
  })
    .input(
      z.object({
        collectorIds: z.array(ResourceIdSchema).max(200).default([]),
        strategyIds: z.array(ResourceIdSchema).max(200).default([]),
      }),
    )
    .output(DefinitionNamesSchema),

  /**
   * Run a collector script (inline-script TS or the shell `script`
   * collector) against an editable sample context, using the same
   * sandboxed runner the real collector uses. Lets operators test a
   * collector script in the editor without scheduling a real execution.
   *
   * Gated by `configuration.manage` (edit level, NOT operate) because
   * authoring a collector script already executes code on the central
   * backend - same privilege. The run is central-only and time-bounded.
   */
  testCollectorScript: proc({
    docs: {
      summary: "Run a collector script in the sandbox against sample data without saving",
      sideEffects: [
        "Executes the script in the sandbox; nothing is stored.",
      ],
      idempotent: false,
    },
    ai: { handTool: healthcheckAiTools.testScript },
    operationType: "mutation",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Editor utility: runs a sandboxed script test with no config/system instance
    // to scope on. Gated by MANAGE capability on the healthcheck type (a manage
    // grant on any check, or create-capability), so a team-scoped manager can
    // test a collector script without the global rule. Authoring a script is
    // already the same privilege as running this test.
    instanceAccess: { by: "type", action: "manage" },
  })
    .input(CollectorScriptTestInputSchema)
    .output(CollectorScriptTestResultSchema),

  /**
   * "Test now": run a DRAFT check once, as it would run for real, without
   * saving or storing anything. Works for every check type. Runs for one
   * environment (its catalog fields reach templates) on one location: the
   * core, or a satellite. Stored secrets of an existing check are merged
   * server-side (the editor holds redacted config). The target passes the
   * same SSRF guard a real run does; the call is rate limited per user.
   * Returns the shared `ResultEnvelope` the `ResultViewer` renders.
   */
  testNow: proc({
    docs: {
      summary: "Run a draft health check once and return its result without saving",
      sideEffects: [
        "Probes the target once from the chosen location; nothing is stored.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Run a health check now",
      effect: "mutate",
      names: {
        existingConfigurationId: { resource: "healthcheck.healthcheck", noun: "health check" },
        satelliteId: { noun: "satellite", read: { procedure: "listSatellites", plugin: "satellite", items: "satellites" } },
        "upToStep.collectorEntryId": { readable: true },
        "upToStep.stepId": { readable: true },
      },
      destructiveWhen: testNowNeedsConfirmation,
      description:
        "Test a drafted health check now: run it once against its target and return the verdict, which rules passed or failed and the raw response. Nothing is saved. Use it to check a draft from {{tool:healthcheck.propose}} before proposing, or to debug a failing check.",
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Editor utility with no saved instance to scope on (a draft): MANAGE on
    // any check or the create capability lets a team-scoped manager test.
    instanceAccess: { by: "type", action: "manage" },
    // test-now-access.ts, secret-reference-access.ts and
    // destination-secret-access.ts + their behavioral tests.
    accessNote: {
      summary:
        "testing an edit of a saved check (existingConfigurationId) also " +
        "requires manage on that check, and systemId requires read on that " +
        "system. Secrets follow the rules of saving: a new reference, or a " +
        "stored secret used somewhere new, requires global health-check manage " +
        "or secrets.secret-reference.operate.",
    },
  })
    .input(TestNowInputSchema)
    .output(ResultEnvelopeSchema),

  /**
   * The raw response captured for a run (HTTP body capped at 64 KiB, masked
   * headers), keyed by collector entry id. Captures exist only for failing
   * runs and the last healthy run per check, system, environment and
   * location. Authorized like {@link getRunById}.
   */
  getRunCaptures: proc({
    ai: {
      label: "Get health check run captures",
      effect: "read",
      callAssistant: true,
      description:
        "Get the raw response captured for one health-check run (response body, headers). Only failing runs and the last healthy run keep one. Run ids come from {{tool:healthcheck.getDetailedHistory}}.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(z.object({ runId: ResourceIdSchema }))
    .output(RunCapturesSchema.nullable()),

  // ==========================================================================
  // CONFIGURATION MANAGEMENT (userType: "authenticated")
  //
  // Config reads (and the create/update responses) are REDACTED: every
  // `x-secret` field of the strategy config and each collector config is
  // stripped server-side - stored values, `${{ secrets.* }}` references, and
  // internal markers never reach a client or a model context. On update, a
  // blank/absent secret means "keep the stored value".
  // ==========================================================================

  getConfigurations: proc({
    ai: {
      label: "List health checks",
      effect: "read",
      callAssistant: true,
      id: "healthcheck.status",
      description:
        "List the health checks and their current status, including which are failing or unhealthy. Use this when asked what is down, failing or unhealthy.",
      core: true,
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.read],
    // List post-filter: each item has a string `.id` matching the
    // `healthcheck.configuration` grant resourceId.
    instanceAccess: { by: "listFilter" },
  }).output(
    z.object({ configurations: z.array(HealthCheckConfigurationSchema) }),
  ),

  /**
   * Single-configuration read (the editor's loader). AUTHORIZED IN THE
   * HANDLER, not declaratively: global `configuration.read`/`.manage` (or
   * wildcard/service), a team role on the configuration (direct or inherited from an assigned system), OR read access
   * to a system the configuration is ASSIGNED to - a system's team may
   * inspect the checks that run on their system, the same exposure
   * {@link getSystemConfigurations} already allows. That OR over a parent
   * relation is not expressible with the middleware's instanceAccess modes
   * (`idParam` would lock out pure system managers), so `access` is
   * deliberately empty and the router enforces the rule via
   * `assignment-access.ts` (fail-closed). An unauthorized caller gets the
   * same `null` as a missing id, so configuration ids don't leak
   * existence. A missing or unreadable check is an explicit `null` (like
   * `catalog.getSystem`), never an empty response body.
   */
  getConfiguration: proc({
    docs: {
      summary: "Get one health check by id",
      notes: [
        "Returns `null` when no check has this id, or when the caller may not read it (the two are indistinguishable on purpose, so ids do not leak existence).",
        "`deleteConfiguration` and `disassociateSystem` succeed for a missing target; read the check first when you need to know whether it existed.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Get health check",
      effect: "read",
      callAssistant: true,
      description:
        "Get one health-check configuration by id with its strategy, interval, collectors, assertions and paused state. Secret values are redacted. Find the id with {{tool:healthcheck.status}}.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(HealthCheckConfigurationSchema.nullable()),

  createConfiguration: proc({
    docs: {
      summary: "Create a health check configuration (not yet assigned to any system)",
      description: "Creates the reusable check definition. It only runs once assigned to a system with `associateSystem`, or use `createAndAssign` for both in one step.",
      sideEffects: [
        "Stores the configuration (secret values are kept as internal secrets, not in the config) and writes an owning-team grant for the creator's team.",
        "Records an entry in the configuration change log.",
        "Drops the per-system health status caches and broadcasts a realtime refresh.",
      ],
      notes: [
        "A newly added `${{ secrets.NAME }}` reference needs global health-check manage or the secret-reference operate rule.",
        "Agents use `healthcheck.propose`, which validates the draft first.",
      ],
      errors: [
        { code: "CONFLICT", when: "A collector that forbids duplicates already has an identical check." },
      ],
      idempotent: false,
    },
    ai: { handTool: healthcheckAiTools.propose },
    operationType: "mutation",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Create-mode: an optional requested owning team (`teamId`) lets a
    // team member with a create-capability grant create the config; the
    // middleware writes the owning-team grant for the created `id`.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
    // Handler-enforced (secret-reference-access.ts + its behavioral test).
    accessNote: {
      summary:
        "a NEWLY added ${{ secrets.NAME }} reference (strategy/collector config " +
        "or secretEnv) additionally requires global health-check manage OR " +
        "secrets.secret.use.manage; unchanged references are not re-checked.",
    },
  })
    // Extend (not mutate the base schema) so `teamId` does NOT leak into
    // Update/Validate inputs, which derive from CreateHealthCheckConfigurationSchema.
    .input(
      CreateHealthCheckConfigurationSchema.extend({
        teamId: ResourceIdSchema.optional(),
      }),
    )
    .output(HealthCheckConfigurationSchema),

  /**
   * Deep-validate a proposed health-check configuration WITHOUT persisting it.
   * Runs the SAME strategy/collector resolution + migrate-then-validate-strict
   * logic the create / gitops-apply path uses, so propose-time errors match
   * apply-time errors. Gated by `configuration.manage` (the privilege the
   * create form requires); the mirror of automation's `validateDefinition`.
   */
  validateConfiguration: proc({
    ai: {
      label: "Validate health check",
      effect: "read",
      callAssistant: true,
      description:
        "Validate a proposed health-check configuration against the live strategy and collector registries and return any errors. Persists nothing; pass existingConfigurationId when validating an edit of a stored check.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Editor utility: validates a proposed config without persisting; no existing
    // instance id to scope on (`existingConfigurationId` is optional for create
    // drafts). A team-scoped healthcheck manager validates in the editor, so gate
    // by MANAGE capability on the healthcheck type (type-scoped manage), not the
    // global rule. Mirror of the already-type-scoped testCollectorScript.
    instanceAccess: { by: "type", action: "manage" },
  })
    // `existingConfigurationId` marks this as validating an UPDATE to a stored
    // config: the handler restores that config's stored secrets into the
    // proposed body before validating, so a blank/absent `x-secret` field
    // (the reads are redacted) does not spuriously fail a required-secret
    // check. Validation never returns the restored values. Omit it to
    // validate a brand-new (create) draft, where blank secrets stay required.
    .input(
      ValidateConfigurationInputSchema.extend({
        existingConfigurationId: ResourceIdSchema.optional(),
      }),
    )
    .output(ValidateConfigurationResultSchema),

  updateConfiguration: proc({
    gitops: { kind: "Healthcheck", idParam: "id" },
    docs: {
      summary: "Change a health check configuration",
      sideEffects: [
        "Stores the new version; the response redacts secrets.",
        "Records the before and after diff (secrets redacted) in the configuration change log.",
        "Drops the per-system health status caches for every system using it and broadcasts a realtime refresh.",
      ],
      notes: [
        "Changing a destination (host, url, port, proxy) while keeping a stored secret requires re-entering it unless you may use secrets.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No configuration has this id." },
        { code: "CONFLICT", when: "The new settings duplicate another check on a collector that forbids duplicates." },
      ],
      idempotent: true,
    },
    ai: { handTool: healthcheckAiTools.update },
    operationType: "mutation",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Update scoped by the configuration's own id.
    instanceAccess: { by: "id", idParam: "id" },
    // Handler-enforced (secret-reference-access.ts and
    // destination-secret-access.ts + their behavioral tests).
    accessNote: {
      summary:
        "a NEWLY added ${{ secrets.NAME }} reference (strategy/collector config " +
        "or secretEnv) additionally requires global health-check manage OR " +
        "secrets.secret-reference.operate. The same is required to use a stored " +
        "secret (blank = keep existing, or an unchanged reference) somewhere " +
        "new: at a changed address (host, URL, port, proxy URL, step URL), in " +
        "another field, collector or type of check, or in a changed script or " +
        "step that can read it from secretEnv; otherwise re-enter or clear it.",
    },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema,
        body: UpdateHealthCheckConfigurationSchema,
      }),
    )
    .output(HealthCheckConfigurationSchema),

  deleteConfiguration: proc({
    gitops: { kind: "Healthcheck", idParam: "id" },
    docs: {
      summary: "Delete a health check configuration",
      sideEffects: [
        "Deletes the configuration and its stored secrets; its system assignments and dependent records are removed by cascade.",
        "Removes the configuration's team grants.",
        "Records the deletion in the configuration change log.",
        "Drops the per-system health status caches and broadcasts a realtime refresh.",
      ],
      notes: [
        "Idempotent: succeeds even when no check has this id, so a success does not prove the check existed. Read it first with `getConfiguration` (which returns `null` when missing or unreadable) if you need to know.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete health check",
      effect: "destructive",
      id: "healthcheck.delete",
      description: "Delete a health-check configuration by id. Destructive and cannot be undone: it also removes the check's system assignments. Succeeds even when the id does not exist, so read it first ({{tool:healthcheck.getConfiguration}} returns null when missing) if you need to know. Find the id with the health-check read tools first.",
      preview: {
        summary: "Delete health check \"{current.name}\" (strategy {current.strategyId}). This is permanent and also removes its system assignments.",
        current: {
          procedure: "getConfiguration",
          args: {
            id: "id",
          },
          notFound: "No health check found with that id. List health checks first to get a valid id.",
        },
      },
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Scoped by the configuration's own id. Input reshaped from a bare
    // `z.string()` to `{ id }` so the middleware can read `input.id`.
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: healthCheckResourceTypes.configuration, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.void()),

  pauseConfiguration: proc({
    gitops: { kind: "Healthcheck", idParam: "id" },
    docs: {
      summary: "Pause a health check everywhere",
      sideEffects: [
        "Marks the configuration paused: scheduled runs are skipped and the check is excluded from system health.",
        "Recomputes the rollup health of every system it is assigned to; a degraded to healthy recovery closes any SLO downtime it was holding open.",
        "Records the action in the configuration change log, drops the status caches and broadcasts a realtime refresh.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Pause health check",
      effect: "mutate",
      description:
        "Pause a health check so it stops running on every system it is assigned to; its assignments are kept. Resume it with {{tool:healthcheck.resumeConfiguration}}. Find the id with {{tool:healthcheck.status}}.",
    },
    userType: "authenticated",
    // OPERATE: acts on an existing check without changing its configuration.
    // A team grant at the manage level (editor/owner) also passes.
    access: [healthCheckAccess.configuration.operate],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.void()),

  resumeConfiguration: proc({
    gitops: { kind: "Healthcheck", idParam: "id" },
    docs: {
      summary: "Resume a paused health check",
      sideEffects: [
        "Clears the paused flag so runs resume on the next schedule tick.",
        "Records the action in the configuration change log, drops the status caches and broadcasts a realtime refresh.",
      ],
      notes: [
        "Health is intentionally not recomputed on resume: only a fresh run decides whether the check is still failing.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Resume health check",
      effect: "mutate",
      description:
        "Resume a paused health check so it runs again on its assigned systems. Find the id with {{tool:healthcheck.status}}.",
    },
    userType: "authenticated",
    // OPERATE: acts on an existing check without changing its configuration.
    // A team grant at the manage level (editor/owner) also passes.
    access: [healthCheckAccess.configuration.operate],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.void()),

  // ==========================================================================
  // SYSTEM ASSOCIATION (userType: "authenticated")
  // ==========================================================================

  getSystemConfigurations: proc({
    ai: {
      label: "List health checks for system",
      effect: "read",
      callAssistant: true,
      id: "healthcheck.listSystemChecks",
      description:
        "List the health checks assigned to one system, given its systemId (resolve a system name to its id with {{tool:catalog.listSystems}}). Returns each assigned check's id, name, strategy, interval, collectors, assertions and paused state. Use this to answer which checks monitor a system, or to attribute a failing check to a system; {{tool:healthcheck.status}} lists all checks without the system mapping.",
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.read],
    // Reads all health-check configs associated with a specific system.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(z.array(HealthCheckConfigurationSchema)),

  getSystemAssociations: proc({
    ai: {
      label: "Get system health check associations",
      effect: "read",
      callAssistant: true,
      description:
        "List the check assignments of one system, with each assignment's enabled flag, state thresholds, satellites, environments and notification policy. Resolve the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    // STATUS level, not configuration read: this is the assignment view a
    // system page shows (which checks run, thresholds, where, enabled), not
    // the check's strategy configuration payload. Signed-in callers only
    // (satellite ids and notification policy are not guest-safe).
    access: [healthCheckAccess.status],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(
      z.array(
        z.object({
          configurationId: z.string(),
          configurationName: z.string(),
          enabled: z.boolean(),
          stateThresholds: StateThresholdsSchema.optional(),
          /** Recovery time in seconds; null = Automatic (about two runs, 2 to 30 minutes). */
          recoverySeconds: RecoverySecondsSchema,
          /** IDs of satellites assigned to execute this health check */
          satelliteIds: z.array(z.string()).optional(),
          /**
           * Per-SATELLITE environment scoping, keyed by satellite id. Absent
           * key = that satellite runs every environment the assignment
           * resolves to; `[]` = one env-less run on it; non-empty = those ids,
           * intersected with the assignment's own set (a satellite can narrow
           * but never widen). Lets a prod satellite run only prod.
           */
          satelliteEnvironmentIds: z
            .record(z.string(), z.array(z.string()).nullable())
            .optional(),
          /**
           * Per-assignment environment selector. null = all current
           * environments; [] = opt out (env-less); non-empty = those ids.
           */
          environmentIds: z.array(z.string()).nullable().optional(),
          /** Whether to also run this check locally on the core (default: true) */
          includeLocal: z.boolean(),
          /** Per-association notification policy (omitted = platform defaults) */
          notificationPolicy: NotificationPolicySchema.optional(),
          /** Retention of this assignment's run data (null = platform default). */
          retentionConfig: RetentionConfigSchema.nullable(),
          /** The settings that follow the check's defaults (the rest are overrides). */
          inheritedFields: z.array(InheritableAssignmentFieldSchema),
        }),
      ),
    ),

  /**
   * Bulk count of health-check assignments per system, keyed by systemId.
   * Powers the catalog manager's per-system "Health Checks" badge for the whole
   * visible list in ONE request instead of an N+1 fan-out of
   * {@link getSystemAssociations} (one request per row, each holding a pooled
   * connection that contends with the run executor). A system with no
   * assignments reports `0`. The output record is keyed by systemId, so
   * `parent` with `record` gates EACH entry on the caller's
   * `catalog.system` read grant, matching the per-system read exactly (a
   * team-scoped user only sees counts for systems they may read).
   */
  getBulkAssignedHealthCheckCounts: proc({
    ai: {
      label: "Get assigned health check counts",
      effect: "read",
      callAssistant: true,
      description:
        "Count the health checks assigned to each of several systems in one call, keyed by system id. Resolve system ids with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    // STATUS level: counts only (a system page / catalog badge shows them).
    access: [healthCheckAccess.status],
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "counts" },
  })
    // POST avoids URL-length limits when many systemIds are batched.
    .route({ method: "POST" })
    .input(z.object({ systemIds: z.array(ResourceIdSchema).max(MAX_BULK_SYSTEM_IDS) }))
    .output(z.object({ counts: z.record(z.string(), z.number()) })),

  /**
   * Configuration-centric inverse of {@link getSystemAssociations}: every
   * system a configuration is assigned to, with the per-assignment settings.
   * Powers the check editor's Assignment section.
   *
   * AUTHORIZED IN THE HANDLER, not declaratively: global
   * `configuration.read`/`.manage` (or wildcard/service) or a team grant on
   * the CONFIGURATION sees every row (a check's owning team may see where
   * their check runs, mirroring the run-history feed's scoping); otherwise
   * rows are filtered to the systems the caller may READ (a system's team
   * sees the assignments that run on their system); a caller with neither is
   * forbidden. That OR-with-row-filtering is not expressible with the
   * middleware's instanceAccess modes (`idParam` on the config would lock out
   * pure system managers; `listFilter` post-filters by each row's OWN id, but
   * rows are keyed by systemId while the grant anchors on the configuration),
   * so `access` is deliberately empty and the router enforces the rule via
   * `assignment-access.ts` (fail-closed).
   */
  getConfigurationAssignments: proc({
    ai: {
      label: "Get health check assignments",
      effect: "read",
      callAssistant: true,
      description:
        "List the systems a health check is assigned to, with each assignment's settings (enabled flag, thresholds, satellites, environments, notification policy). Find the check id with {{tool:healthcheck.status}}.",
    },
    userType: "authenticated",
    access: [],
    // Handler-enforced compound authz (no declarative mode fits: one arm needs a
    // DB-derived set and the outcome is graded). Backed by
    // `resolveAssignmentRowScope` + `assignment-access.test.ts` - see
    // `.claude/rules/rlac.md`.
    accessNote: {
      summary:
        "authorized by global health-check configuration read (or manage) on a " +
        "configuration that is not private to other teams, OR a team role that " +
        "manages the configuration (sees all rows); otherwise rows are scoped to " +
        "the assigned systems the caller may read. A team role on the " +
        "configuration is direct, or inherited from its assigned systems.",
    },
  })
    .input(
      z.object({
        configurationId: ResourceIdSchema.describe("Id of the health check configuration."),
      }),
    )
    .output(
      z.array(
        z.object({
          systemId: z.string(),
          /** Resolved display name; falls back to the id when unresolvable. */
          systemName: z.string(),
          enabled: z.boolean(),
          stateThresholds: StateThresholdsSchema.optional(),
          /** Recovery time in seconds; null = Automatic (about two runs, 2 to 30 minutes). */
          recoverySeconds: RecoverySecondsSchema,
          /** IDs of satellites assigned to execute this health check */
          satelliteIds: z.array(z.string()).optional(),
          /**
           * Per-SATELLITE environment scoping, keyed by satellite id. Absent
           * key = that satellite runs every environment the assignment
           * resolves to; `[]` = one env-less run on it; non-empty = those ids,
           * intersected with the assignment's own set (a satellite can narrow
           * but never widen). Lets a prod satellite run only prod.
           */
          satelliteEnvironmentIds: z
            .record(z.string(), z.array(z.string()).nullable())
            .optional(),
          /**
           * Per-assignment environment selector. null = all current
           * environments; [] = opt out (env-less); non-empty = those ids.
           */
          environmentIds: z.array(z.string()).nullable().optional(),
          /** Whether to also run this check locally on the core (default: true) */
          includeLocal: z.boolean(),
          /** Per-association notification policy (omitted = platform defaults) */
          notificationPolicy: NotificationPolicySchema.optional(),
          /** Retention of this assignment's run data (null = platform default). */
          retentionConfig: RetentionConfigSchema.nullable(),
          /** The settings that follow the check's defaults (the rest are overrides). */
          inheritedFields: z.array(InheritableAssignmentFieldSchema),
        }),
      ),
    ),

  /**
   * Resolve the per-environment slices a (system, configuration) assignment
   * should enqueue for a ONE-OFF run. Returns the environment ids to run, or
   * `[null]` (a single env-less run) when the assignment has no effective
   * environments. This is the SAME fan-out the `run_now` automation and the
   * recurring scheduler use, exposed so cross-plugin callers (e.g. the log-stream
   * fast-path health trigger) enqueue exactly the slices the executor will accept
   * - an env-less job for an env-assigned system is skipped as stale, so a caller
   * that hardcodes `environmentId: null` is a silent no-op.
   *
   * A no-instance utility read reached by a team-scoped healthcheck manager (and
   * by the trusted service principal the fast-path uses), so it is gated by ANY
   * healthcheck read capability (`type-scoped` read), matching the utility reads
   * (`getNotificationDefaults`) rather than the global rule. Fail-open: a catalog
   * resolution failure collapses to a single env-less run.
   */
  resolveEnqueueEnvironments: proc({
    ai: {
      label: "Resolve health check environments",
      effect: "read",
      callAssistant: true,
      description:
        "Resolve which environments a one-off run of a check on a system would execute for. Returns environment ids, or a single null for an environment-less run.",
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.read],
    instanceAccess: { by: "type" },
  })
    .input(
      z.object({
        configurationId: ResourceIdSchema.describe("Id of the health check configuration."),
        systemId: ResourceIdSchema.describe("Id of the system."),
      }),
    )
    .output(z.object({ environmentIds: z.array(z.string().nullable()) })),

  associateSystem: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Assign a health check to a system, or update the assignment",
      description: "Upserts the assignment of one configuration to one system: enabled flag, state thresholds, satellites, environments and notification policy.",
      sideEffects: [
        "Creates or updates the assignment and records it in the configuration change log.",
        "When enabled, schedules the recurring run jobs for the system immediately.",
        "Recomputes the system's rollup health, emits the assignment-changed hook (satellite sync listens) and broadcasts a realtime refresh.",
      ],
      notes: [
        "You need manage on the system and read access to the configuration.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Assign health check to system",
      effect: "mutate",
      names: {
        "body.configurationId": { resource: "healthcheck.healthcheck", noun: "health check" },
        "body.satelliteIds": { noun: "satellite", read: { procedure: "listSatellites", plugin: "satellite", items: "satellites" } },
      },
      description:
        "Assign an existing health check to a system, or update an existing assignment's settings, and schedule it. Find the check id with {{tool:healthcheck.status}} and the system id with {{tool:catalog.listSystems}}. To create and assign a new check in one step use {{tool:healthcheck.propose}}.",
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Mutation that adds a check association to a system — requires manage on the system.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "manage", idParam: "systemId" },
    // Handler-enforced (resolveAssociateConfigurationAccess +
    // assignment-access.test.ts).
    accessNote: {
      summary:
        "attaching a configuration not yet assigned to the system additionally " +
        "requires read access to that configuration (global health-check read on " +
        "a configuration that is not private to other teams, or a team role on it " +
        "or on a system it is assigned to); updating an existing assignment does not.",
    },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        body: AssociateHealthCheckSchema,
      }),
    )
    .output(z.void()),

  /**
   * Atomically create a health-check configuration AND assign it to a system
   * (the common 1-1 onboarding case where a system gets exactly one check).
   * Closes the "dormant unassigned check" gap: a check that is created but
   * never assigned runs nothing. Both writes happen in one transaction, and
   * when `enabled` (the default) the check is scheduled immediately, exactly
   * like `associateSystem`.
   *
   * Authorization is scoped on the TARGET SYSTEM (`catalog.system` manage),
   * since that is the resource the assignment attaches to; the feature-level
   * `configuration.manage` gate also applies. The created config carries no
   * team-ownership grant (matching the GitOps create path); reach for
   * `createConfiguration` + `associateSystem` when the new config must be owned
   * by a specific team.
   */
  createAndAssign: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Create a health check and assign it to one system in one step",
      sideEffects: [
        "Creates the configuration and the system assignment atomically.",
        "Writes an owning-team grant for the creator's team.",
        "Records \"created\" and \"assigned\" entries in the configuration change log.",
        "When enabled, schedules the recurring run jobs right away.",
        "Recomputes the system's rollup health and emits the assignment-changed hook (satellite sync listens).",
      ],
      notes: [
        "A newly added `${{ secrets.NAME }}` reference needs global health-check manage or the secret-reference operate rule.",
        "Agents use `healthcheck.propose`.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      errors: [
        { code: "CONFLICT", when: "A collector that forbids duplicates already has an identical check." },
      ],
      idempotent: false,
    },
    ai: { handTool: healthcheckAiTools.propose },
    operationType: "mutation",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "manage", idParam: "systemId" },
    // Handler-enforced (secret-reference-access.ts + its behavioral test).
    accessNote: {
      summary:
        "a NEWLY added ${{ secrets.NAME }} reference (strategy/collector config " +
        "or secretEnv) additionally requires global health-check manage OR " +
        "secrets.secret.use.manage; unchanged references are not re-checked.",
    },
  })
    .input(CreateAndAssignHealthCheckSchema)
    .output(HealthCheckConfigurationSchema),

  // `getPlatformNotificationDefaults` / `setPlatformNotificationDefaults` come from
  // `notificationDefaultsSettings` (the read is type-scoped, the write global).
  ...notificationDefaultsSettings.procedures,

  disassociateSystem: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Remove a health check from a system",
      sideEffects: [
        "Deletes the assignment and records \"unassigned\" in the configuration change log.",
        "Drops the system's status cache, emits the assignment-changed hook and broadcasts a realtime refresh.",
      ],
      notes: [
        "Idempotent: succeeds even when the check is not assigned to the system (or does not exist), so a success does not prove an assignment was removed. Read `getSystemAssociations` first if you need to know.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Unassign health check from system",
      effect: "destructive",
      names: {
        configurationId: { resource: "healthcheck.healthcheck", noun: "health check" },
      },
      description:
        "Remove a health check's assignment from a system so the check no longer runs there. The check itself is kept. Succeeds even when no such assignment exists, so read {{tool:healthcheck.getSystemAssociations}} first if you need to know. Find ids with {{tool:healthcheck.getSystemAssociations}}.",
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Mutation that removes a check association from a system — requires manage on the system.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "manage", idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.describe("Id of the system."),
        configurationId: ResourceIdSchema
          .describe("Id of the health check configuration to remove."),
      }),
    )
    .output(z.void()),

  // ==========================================================================
  // RETENTION CONFIGURATION (userType: "authenticated" with manage access)
  // ==========================================================================

  getRetentionConfig: proc({
    ai: {
      label: "Get health check retention",
      effect: "read",
      callAssistant: true,
      description:
        "Get the run-data retention settings for one check on one system, or null when the defaults apply. Find the check id with {{tool:healthcheck.status}}.",
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.read],
    // Scoped to the health-check configuration by its own id.
    instanceAccess: { by: "id", idParam: "configurationId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        configurationId: ResourceIdSchema,
      }),
    )
    .output(
      z.object({
        retentionConfig: RetentionConfigSchema.nullable(),
      }),
    ),

  updateRetentionConfig: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Set how long raw run data is kept for one system and check",
      sideEffects: [
        "Stores the retention settings used by the retention job for that assignment.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Update health check retention",
      effect: "destructive",
      names: {
        configurationId: { resource: "healthcheck.healthcheck", noun: "health check" },
      },
      description:
        "Set or clear the run-data retention settings for one check on one system. Shorter retention lets older run data be pruned; pass null to return to the defaults.",
    },
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    // Scoped to the health-check configuration by its own id.
    instanceAccess: { by: "id", idParam: "configurationId" },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        configurationId: ResourceIdSchema,
        // Omitted days keep their value; null returns to the check's default.
        retentionConfig: partialUpdate(RetentionConfigSchema).nullable(),
      }),
    )
    .output(z.void()),

  // ==========================================================================
  // HISTORY & STATUS (userType: "public" with read access)
  // ==========================================================================

  getHistory: proc({
    ai: {
      label: "Get health check history",
      effect: "read",
      callAssistant: true,
      id: "healthcheck.runHistory",
      description:
        "List individual historical health-check runs for a small window or a few specific failures. Filter by systemId, a startDate and endDate window, and statusFilter (for example unhealthy or degraded), and keep limit small because each run is a row. For a wide window or questions about how often, how much downtime or uptime over the last days, use {{tool:healthcheck.runStats}} instead, which returns counts and latency stats rather than thousands of rows. Use {{tool:healthcheck.status}} for the current state.",
      projectResult: projectRunHistoryForModel,
    },
    userType: "public",
    // AUTHORIZED IN THE HANDLER (status-run-scope.ts + status-run-scope.test.ts):
    // systemId is optional, so no declarative mode scopes it, and
    // `{ by: "global" }` refused every team-grant holder.
    access: [],
    accessNote: STATUS_RUN_ACCESS_NOTE,
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.optional(),
        configurationId: ResourceIdSchema.optional(),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().optional(),
        /** Filter by source: "local" = core only, satellite UUID = specific satellite, undefined = all */
        sourceFilter: z.string().max(200).optional(),
        /** Restrict runs to the listed statuses. Omitted/empty = no filter. */
        statusFilter: z.array(HealthCheckStatusSchema).max(10).optional(),
        /**
         * Restrict to runs of a single environment. `null` filters to the
         * env-less slice (the opt-out / no-membership case); omitted means
         * no environment filter (all runs of the (system, configuration)).
         * Applied server-side at the DB so the drawer's per-env view gets
         * clean, paginated data — not a client-side filter on top of a
         * mixed-env pool.
         */
        environmentId: ResourceIdSchema.nullish(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(10)
          .describe("Page size (1-100, default 10)."),
        offset: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe("Number of runs to skip (default 0)."),
        sortOrder: z.enum(["asc", "desc"]),
      }),
    )
    .output(
      z.object({
        runs: z.array(HealthCheckRunPublicSchema),
        total: z.number(),
      }),
    ),

  getRunStats: proc({
    ai: {
      label: "Get health check run statistics",
      effect: "read",
      callAssistant: true,
      id: "healthcheck.runStats",
      description:
        "Summarize health-check runs over a window: total and per-bucket counts by status, uptime percentage and latency stats (average, min, max, p95; p95 is left out where only daily summaries are left, after 30 days by default). Prefer this over {{tool:healthcheck.runHistory}} for any question about how often, how much downtime, uptime or latency trend over the last hours or days, because it returns compact aggregates instead of raw rows. Filter by systemId, configurationId, startDate, endDate and statusFilter, and set maxBuckets for the time-series resolution (default 24).",
    },
    userType: "public",
    // AUTHORIZED IN THE HANDLER, like getHistory (status-run-scope.ts).
    access: [],
    accessNote: STATUS_RUN_ACCESS_NOTE,
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.optional(),
        configurationId: ResourceIdSchema.optional(),
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        /** Filter by source: "local" = core only, satellite UUID = specific satellite, undefined = all */
        sourceFilter: z.string().max(200).optional(),
        /** Restrict the runs counted to the listed statuses. Omitted/empty = all. */
        statusFilter: z.array(HealthCheckStatusSchema).max(10).optional(),
        /**
         * Restrict to runs of a single environment (server-side DB filter).
         * `null` → env-less slice; omitted → no env filter (all runs of
         * the (system, configuration)). Same semantics as `getHistory`.
         */
        environmentId: ResourceIdSchema.nullish(),
        /**
         * Restrict to runs of ANY of these environments (server-side DB
         * filter). Omitted/empty = no environment filter. Distinct from the
         * single `environmentId`: this is the SET filter the status page uses to
         * scope uptime to a page's published environments (union of the
         * selected envs). When both are given they AND together.
         */
        environmentIds: z.array(ResourceIdSchema).max(200).optional(),
        /** Max time-series buckets to return (default 24, max 100). */
        maxBuckets: z.number().int().min(1).max(100).default(24),
      }),
    )
    .output(RunStatsSchema),

  /**
   * Bulk variant of {@link getRunStats}, keyed by systemId. Backs the public
   * status page's `systemHealth` uptime column so a page with N systems pays
   * ONE request instead of an N+1 fan-out of per-system {@link getRunStats}
   * calls (each holding a pooled connection that contends with the run
   * executor). All systems share one `[startDate, endDate]` window and
   * `maxBuckets`. Systems with no runs in the window are OMITTED from `stats`
   * (matching the single endpoint's zero-run semantics: nothing to report).
   *
   * `record: "stats"` mirrors {@link getBulkSystemHealthStatus} exactly (the
   * established bulk-by-systemIds mode on the same public `status` rule) - only
   * the record-key name differs. Each systemId key is post-filtered against the
   * caller's health-status access, so a team-scoped caller only sees stats for
   * systems they may view.
   */
  getBulkRunStats: proc({
    ai: {
      label: "Get bulk health check run statistics",
      effect: "read",
      callAssistant: true,
      description:
        "Get run statistics (counts, uptime percentage, latency, a small bucket series) for several systems over one window in a single call, keyed by system id. Resolve system ids with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [healthCheckAccess.status],
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "stats" },
  })
    // POST avoids URL-length limits when many systemIds are batched.
    .route({ method: "POST" })
    .input(
      z.object({
        systemIds: z.array(ResourceIdSchema).max(MAX_BULK_SYSTEM_IDS),
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        /**
         * Restrict every system's runs to ANY of these environments
         * (server-side DB filter). Omitted/empty = no environment filter. Used
         * by the status page's `systemHealth` uptime column to scope uptime to a
         * page's published environments (union of the selected envs).
         */
        environmentIds: z.array(ResourceIdSchema).max(200).optional(),
        /** Max time-series buckets per system (default 24, max 100). */
        maxBuckets: z.number().int().min(1).max(100).default(24),
        /**
         * `false` leaves `p95LatencyMs` out of the answer. Much faster for many
         * systems over a long window, because no single latency is read.
         */
        percentiles: z.boolean().optional(),
      }),
    )
    .output(z.object({ stats: z.record(z.string(), RunStatsSchema) })),

  /**
   * Per-CHECK run statistics of ONE system over a window, in a single read: the
   * system hub's "Health checks - last 24 hours" card draws one heartbeat strip
   * per check from this instead of fanning out one `getAggregatedHistory` call
   * per row. Keyed by configuration id; a check with no runs in the window is
   * omitted. Same per-system read gate as {@link getSystemHealthStatus}.
   */
  getSystemCheckHeartbeats: proc({
    ai: {
      label: "Get system check heartbeats",
      effect: "read",
      callAssistant: true,
      description:
        "Get the recent run history of every health check of one system in a single call: per check, the uptime percentage and a bucketed series of healthy / degraded / unhealthy run counts (96 buckets over 24 hours by default), keyed by check id. Use it to see when each check started failing. Resolve the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [healthCheckAccess.status],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        /** Time buckets per check (default 96, max 200). */
        buckets: z.number().int().min(1).max(200).optional().default(96),
        /** Restrict to one environment's runs; omitted = all environments. */
        environmentId: ResourceIdSchema.nullish(),
      }),
    )
    .output(z.object({ checks: z.record(z.string(), RunStatsSchema) })),

  /**
   * Global run-history feed (the History page). AUTHORIZED IN THE HANDLER,
   * not declaratively: the caller needs a team manage grant on a configuration
   * OR on a SYSTEM (a system's owning team sees ALL of its runs, whoever owns
   * the configuration), OR one of the two manage rules globally (every run but
   * those of configurations and systems private to other teams) - the feed is
   * then filtered to exactly those runs. That OR-with-row-filtering on a PAGINATED list is
   * not expressible with the middleware's instanceAccess modes (`listFilter`
   * post-filters by each row's own id and would corrupt `total`/paging; run
   * rows are keyed by run id, grants by configuration/system id), so `access`
   * is deliberately empty and the router enforces the rule via
   * `history-access.ts` (fail-closed).
   */
  getDetailedHistory: proc({
    ai: {
      label: "Get detailed health check history",
      effect: "read",
      callAssistant: true,
      description:
        "Page through the global run history with full run results, filtered by system, check, window, source, environment, status, verdict (failed or transport failure) or failing rule. Use it to inspect why specific runs failed: each run's `explanation` says why in plain words (a headline, each check item by name, every rule in field labels attributed to its item). Keep limit small because every run carries its raw result. For counts over a wide window use {{tool:healthcheck.runStats}}.",
    },
    userType: "authenticated",
    access: [],
    // Handler-enforced compound authz (no declarative mode fits). Backed by
    // `resolveHistoryScope` + `history-access.test.ts` - see
    // `.claude/rules/rlac.md`.
    accessNote: {
      summary:
        "requires a team manage grant on the run's configuration or system, OR " +
        "health-check or system MANAGE globally. A global rule does not cover " +
        "runs of a configuration or system that is private to other teams.",
    },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.optional(),
        configurationId: ResourceIdSchema.optional(),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().optional(),
        /** Filter by source: "local" = core only, satellite UUID = specific satellite, undefined = all */
        sourceFilter: z.string().max(200).optional(),
        /** Restrict runs to the listed statuses. Omitted/empty = no filter. */
        statusFilter: z.array(HealthCheckStatusSchema).max(10).optional(),
        /**
         * Split failing runs by verdict, on the server (so `total` and the
         * pages agree): `transport` = the probe could not complete
         * (connection, timeout, collector error), `failed` = unhealthy
         * because a rule failed.
         */
        verdictFilter: z
          .enum(["failed", "transport"])
          .optional()
          .describe(
            "Only failing runs of one verdict: transport (the probe could not complete) or failed (a rule failed).",
          ),
        /** Only runs where the rule with this key failed (an outcome `key`). */
        failingRuleKey: z
          .string()
          .min(1)
          .max(2000)
          .optional()
          .describe(
            "Only runs where this rule failed: the `key` of an assertion outcome in a run result.",
          ),
        /**
         * Only the newest run that did not pass of each listed check on its
         * system: why each of them fails, in one read (the health check list).
         */
        latestFailureOf: z
          .array(z.object({ configurationId: ResourceIdSchema, systemId: ResourceIdSchema }))
          .min(1)
          .max(100)
          .optional()
          .describe(
            "Only the newest degraded or failed run of each listed check on its system: why each of them fails, in one call.",
          ),
        /**
         * Restrict to runs of a single environment (server-side DB filter).
         * `null` → env-less slice; omitted → no env filter (all runs of
         * the (system, configuration)). Same semantics as `getHistory`.
         */
        environmentId: ResourceIdSchema.nullish(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(10)
          .describe("Page size (1-100, default 10)."),
        offset: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe("Number of runs to skip (default 0)."),
        sortOrder: z.enum(["asc", "desc"]),
      }),
    )
    .output(
      z.object({
        runs: z.array(
          HealthCheckRunSchema.extend({
            /** The check's name; absent when the check was deleted. */
            configurationName: z.string().optional(),
          }),
        ),
        total: z.number(),
      }),
    ),

  /**
   * Single-run detail. AUTHORIZED IN THE HANDLER against the fetched run's
   * OWN configuration/system (so the anchor cannot be spoofed via input):
   * the rule of `getDetailedHistory` for that one run. An unauthorized
   * caller gets the same explicit `null` as a missing run - run ids don't leak
   * existence. `access` is deliberately empty; see `history-access.ts`.
   */
  getRunById: proc({
    ai: {
      label: "Get health check run",
      effect: "read",
      callAssistant: true,
      description:
        "Get one health-check run with its full raw result and an `explanation`: why it failed in plain words, each check item (collector) by its distinguishing name, and every rule in field labels attributed to its item. Run ids come from {{tool:healthcheck.getDetailedHistory}}.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(
      z.object({
        runId: ResourceIdSchema,
      }),
    )
    .output(HealthCheckRunSchema.nullable()),

  getAggregatedHistory: proc({
    ai: {
      label: "Get aggregated health check history",
      effect: "read",
      callAssistant: true,
      description:
        "Get a bucketed time series of one check on one system over a window (status counts and latency per bucket). Keep targetPoints small; use it for trends instead of listing individual runs.",
    },
    userType: "public",
    access: [healthCheckAccess.status],
    // A slice of ONE system's status data: scoped on the system, like the
    // other per-system status reads. (`by: "id"` on `configurationId` checked
    // configuration ids against `healthcheck.healthcheck.status`, a type no
    // grant is ever keyed on: team-grant holders were refused and a
    // team-private system was not protected.)
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "read",
      idParam: "systemId",
    },
    // Handler-enforced (status-run-scope.ts + its test).
    accessNote: {
      summary:
        "a team-private configuration is denied unless the caller holds a " +
        "team grant on it (the same row rule as runHistory).",
    },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        configurationId: ResourceIdSchema,
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        /** Target number of data points (default: 500). Bucket interval is calculated as (endDate - startDate) / targetPoints */
        targetPoints: z.number().int().min(10).max(2000).default(500),
        /**
         * Restrict to runs / aggregate buckets of a single environment
         * (server-side DB filter across the raw, hourly, and daily tiers
         * the cross-tier aggregation engine reads). `null` → env-less
         * slice; omitted → no env filter (all envs of the (system,
         * configuration)).
         */
        environmentId: ResourceIdSchema.nullish(),
      }),
    )
    .output(
      z.object({
        buckets: z.array(AggregatedBucketBaseSchema),
        /** The calculated bucket interval in seconds */
        bucketIntervalSeconds: z.number(),
      }),
    ),

  /**
   * Detailed per-configuration aggregated history (charts on the history
   * detail page / drawer). AUTHORIZED IN THE HANDLER on the input
   * (`configurationId`, `systemId`) pair - exactly the slice it returns, by
   * the rule of `getDetailedHistory`. `authenticated` (was `public`): anonymous
   * callers can never hold any of those, so a public userType only produced
   * guaranteed-403 attempts. `access` is deliberately empty; see
   * `history-access.ts`.
   */
  getDetailedAggregatedHistory: proc({
    ai: {
      label: "Get detailed aggregated health check history",
      effect: "read",
      callAssistant: true,
      description:
        "Get a bucketed time series with aggregated result data for one check on one system over a window, optionally for one source or environment. Keep targetPoints small.",
    },
    userType: "authenticated",
    access: [],
  })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        configurationId: ResourceIdSchema,
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        /** Filter by source: "local" = core only, satellite UUID = specific satellite, undefined = all */
        sourceFilter: z.string().max(200).optional(),
        /** Target number of data points (default: 500). Bucket interval is calculated as (endDate - startDate) / targetPoints */
        targetPoints: z.number().int().min(10).max(2000).default(500),
        /**
         * Restrict to runs / aggregate buckets of a single environment
         * (server-side DB filter; same semantics as
         * `getAggregatedHistory`).
         */
        environmentId: ResourceIdSchema.nullish(),
      }),
    )
    .output(
      z.object({
        buckets: z.array(AggregatedBucketSchema),
        /** The calculated bucket interval in seconds */
        bucketIntervalSeconds: z.number(),
      }),
    ),

  getSystemHealthStatus: proc({
    ai: {
      label: "Get system health status",
      effect: "read",
      callAssistant: true,
      description:
        "Get the current rolled-up health status of one system and the status of each of its checks. Resolve the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [healthCheckAccess.status],
    // Per-system status read scoped to the catalog system.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(SystemHealthStatusResponseSchema),

  getBulkSystemHealthStatus: proc({
    ai: {
      label: "Get bulk system health status",
      effect: "read",
      callAssistant: true,
      description:
        "Get the current health status of several systems in one call, keyed by system id. Resolve system ids with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [healthCheckAccess.status],
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "statuses" },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemIds: z.array(ResourceIdSchema).max(MAX_BULK_SYSTEM_IDS),
        /**
         * Read each system's health for this ONE environment (its own checks
         * in that environment) instead of the cross-environment rollup.
         * Omitted = the rollup. Lets a surface that is scoped to an
         * environment (the Systems list) show health for the same slice as
         * its other inputs.
         */
        environmentId: ResourceIdSchema.optional(),
      }),
    )
    .output(
      z.object({
        statuses: z.record(z.string(), SystemHealthStatusResponseSchema),
      }),
    ),

  getBulkSystemHeartbeat: proc({
    ai: {
      label: "Get bulk system heartbeat",
      effect: "read",
      callAssistant: true,
      description:
        "Get a compact status strip per system over a time window: the window split into equal buckets, each the worst health-check run status in it (healthy, degraded, unhealthy or no_data). Use it to see when systems were down over the last hours or days. Resolve system ids with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [healthCheckAccess.status],
    // Record keys are SYSTEM ids: filtered by read on catalog.system.
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "heartbeats" },
  })
    .route({ method: "POST" })
    .input(GetBulkSystemHeartbeatInputSchema)
    .output(GetBulkSystemHeartbeatOutputSchema),

  getBulkSystemHealthMatrix: proc({
    ai: {
      label: "Get bulk system health matrix",
      effect: "read",
      callAssistant: true,
      description:
        "Get the current health of several systems broken down per check and per environment, keyed by system id. Use it to see whether a failure is limited to one environment.",
    },
    userType: "public",
    access: [healthCheckAccess.status],
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "statuses" },
  })
    .route({ method: "POST" })
    .input(z.object({ systemIds: z.array(ResourceIdSchema).max(MAX_BULK_SYSTEM_IDS) }))
    .output(
      z.object({
        /**
         * Per-(system, check, environment) health, keyed by systemId. Consumers
         * that need to scope by environment (e.g. the dependency map) read the
         * per-environment slices here rather than the cross-env rollup, since
         * the rollup deliberately hides a single failing environment.
         */
        statuses: z.record(
          z.string(),
          z.object({
            /** Cross-environment rollup (same as getSystemHealthStatus). */
            status: SystemHealthStatusSchema,
            /** Cross-environment per-check statuses. */
            checkStatuses: z.array(SystemCheckStatusSchema),
            /**
             * Per-environment slices, keyed by environment id (real ids only;
             * the env-less slice is folded into the rollup). Each carries that
             * environment's own rollup status and per-check statuses.
             */
            environments: z.record(
              z.string(),
              z.object({
                status: SystemHealthStatusSchema,
                checkStatuses: z.array(SystemCheckStatusSchema),
              }),
            ),
          }),
        ),
      }),
    ),

  getSystemHealthOverview: proc({
    ai: {
      label: "Get system health overview",
      effect: "read",
      callAssistant: true,
      description:
        "Get an overview of one system's checks: each check's name, strategy, interval, enabled and paused state, and current status. Resolve the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [healthCheckAccess.status],
    // Per-system overview scoped to the catalog system.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(
      z.object({
        systemId: z.string(),
        checks: z.array(
          z.object({
            configurationId: z.string(),
            configurationName: z.string(),
            strategyId: z.string(),
            intervalSeconds: z.number(),
            enabled: z.boolean(),
            /**
             * Whether the configuration is paused (execution skipped). The
             * frontend renders a "Paused" pill for paused checks instead of
             * the run-evaluated `status`, since a paused check's stale runs
             * are not a meaningful current verdict. Paused checks also do
             * not contribute to the system's rollup health (see
             * `getSystemHealthStatus`).
             */
            paused: z.boolean(),
            /**
             * Worst-wins across environments within this assignment (mirrors
             * `getSystemHealthStatus`'s rollup derivation). For an
             * assignment with a single env (or only env-less runs) this
             * equals the per-env status. Frontends that want per-env rows
             * render `perEnvironment` instead.
             */
            status: HealthCheckStatusSchema,
            stateThresholds: StateThresholdsSchema.optional(),
            /**
             * The per-assignment environment selector (`systemHealthChecks.
             * environmentIds`): `null` = all current environments, `[]` = opt
             * out (env-less), a non-empty array = exactly those ids. Surfaced so
             * the frontend orphan detection can tuck a slice whose environment
             * was DISABLED for this assignment under "Old checks" - system
             * membership alone can't tell, since the env is still in the system.
             */
            environmentIds: z.array(z.string()).nullable(),
            /**
             * Timestamp of the most recent HEALTHY run across every environment
             * of this assignment, or `undefined` when the check has never had a
             * successful run. Computed independently of the (bounded) sparkline
             * window, so it stays accurate even when a check has been failing
             * for far longer than `recentRuns` covers — letting the UI show
             * "healthy until <time>" / "failing since <time>" at a glance.
             */
            lastSuccessfulRunAt: z.date().optional(),
            /**
             * Recent runs across all environments of this assignment, newest
             * first then chronologically reversed for sparkline display
             * (preserves the pre-multi-env contract;_safe_ for single-env
             * checks). Carry `environmentId` so a per-env UI can split later.
             */
            recentRuns: z.array(
              z.object({
                id: z.string(),
                status: HealthCheckStatusSchema,
                timestamp: z.date(),
                /**
                 * The environment this run targeted, or `null` for the
                 * env-less slice (opt-out / no-membership). The granularity
                 * the UI can group on if it wants per-(check, env) rows.
                 */
                environmentId: z.string().nullable(),
              }),
            ),
            /**
             * Per-SLICE breakdown of this assignment: one entry per
             * (environment, source) pair it fans out to — an environment as
             * probed from one location, the local core or a satellite. Each
             * carries its own rollup `status` and slice-scoped recent runs, so
             * a frontend can render a row per slice and surface an outage that
             * `status` (the worst-wins rollup) intentionally hides in the
             * aggregate view.
             *
             * Named `perEnvironment` for wire compatibility; the source
             * dimension was added when a check that passed locally and failed
             * from a satellite was found to read healthy (both locations'
             * runs interleaved inside one environment entry, which defeats the
             * consecutive evaluator - see `run-slices.ts`).
             */
            perEnvironment: z.array(
              z.object({
                environmentId: z.string().nullable(),
                /** `null` for the local core; a satellite id otherwise. */
                sourceId: z.string().nullable(),
                /** The source's display name as recorded on its runs. */
                sourceLabel: z.string().optional(),
                /**
                 * True when this slice's SOURCE is no longer assigned to the
                 * check (a de-assigned satellite, or the core once
                 * `includeLocal` was turned off). Such a slice keeps its last
                 * runs but no longer contributes to `status`, so the frontend
                 * tucks it under "Old checks" alongside orphaned environments.
                 * Resolved here because the frontend has no view of the
                 * assignment's satellite selectors.
                 */
                sourceOrphaned: z.boolean().optional(),
                status: HealthCheckStatusSchema,
                /**
                 * Most recent HEALTHY run for THIS slice, or `undefined` when
                 * it has never succeeded. Computed independently of the
                 * sparkline window so a row can show since when that specific
                 * location/environment degraded.
                 */
                lastSuccessfulRunAt: z.date().optional(),
                recentRuns: z.array(
                  z.object({
                    id: z.string(),
                    status: HealthCheckStatusSchema,
                    timestamp: z.date(),
                  }),
                ),
              }),
            ),
          }),
        ),
      }),
    ),

  // ==========================================================================
  // SERVICE INTERFACE (userType: "service" — backend-to-backend only)
  // Used by other backend plugins (e.g. automation sensing) for live state.
  // ==========================================================================

  /**
   * Live health-state snapshot for a single system (Wave-2 sensing
   * contract). Returns status, in-status duration, latency, windowed
   * metrics, and suppression-agnostic maintenance state.
   */
  getHealthState: proc({
    docs: {
      summary: "Read the current health state for a system, optionally for one check (service only)",
      description: "Backend-to-backend read for the automation engine and other plugins. `transitionWindowMinutes` (default 60) sets the window for `transitionsInWindow`.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        configurationId: ResourceIdSchema.optional(),
        /** Trailing window (minutes) for `transitionsInWindow`. Default 60. */
        transitionWindowMinutes: z.number().int().min(1).max(10_080).optional(),
      }),
    )
    .output(HealthStateSchema),

  /**
   * Bulk variant of {@link getHealthState}. POST to avoid N+1 from
   * dashboards and multi-system automation rules; all systems share one
   * evaluation timestamp.
   */
  getBulkHealthState: proc({
    docs: {
      summary: "Read the health state of many systems at once (service only)",
      description: "Bulk form of `getHealthState` for the automation engine.",
      notes: [
        "Capped at the maximum bulk system id count.",
        "Uses POST so the id list travels in the body.",
      ],
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemIds: z.array(ResourceIdSchema).max(MAX_BULK_SYSTEM_IDS),
        /** Trailing window (minutes) for `transitionsInWindow`. Default 60. */
        transitionWindowMinutes: z.number().int().min(1).max(10_080).optional(),
      }),
    )
    .output(z.object({ states: z.record(z.string(), HealthStateSchema) })),

  getRunsForAnalysis: proc({
    docs: {
      summary: "Fetch recent runs per assignment for statistical analysis (service only)",
      description: "Backend-to-backend feed for the anomaly engine.",
      notes: [
        "`limitPerAssignment` caps runs per assignment (default 200, max 1000).",
        "`sample: even` spreads the runs over the whole period instead of taking the newest ones.",
      ],
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        startDate: z.coerce.date(),
        limitPerAssignment: z.number().int().min(1).max(1000).default(200),
        /**
         * Which runs to return when the period holds more than the limit:
         * `latest` the newest ones, `even` runs spread evenly over the whole
         * period (in each environment on its own), so a check that runs every
         * minute still describes the period and not its last hours.
         */
        sample: z.enum(["latest", "even"]).default("latest"),
        /**
         * Periods that differ from `startDate`, per check or per check and
         * system. The entry that names the system wins.
         */
        periods: z
          .array(
            z.object({
              configurationId: ResourceIdSchema,
              systemId: ResourceIdSchema.optional(),
              startDate: z.coerce.date(),
            }),
          )
          .max(100_000)
          .default([]),
      }),
    )
    .output(
      z.array(
        z.object({
          systemId: z.string(),
          configurationId: z.string(),
          runs: z.array(
            z.object({
              result: z.record(z.string(), z.unknown()).nullable().optional(),
              /**
               * Environment the run was executed for. null = env-less slice
               * (no environment membership), mirrored from
               * `health_check_runs.environment_id`. Consumed by the anomaly
               * baseline analyzer to fan out per-env stats.
               */
              environmentId: z.string().nullable(),
            }),
          ),
        }),
      ),
    ),
};

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(HealthCheckApi);
export const HealthCheckApi = createClientDefinition({ plugin: pluginMetadata, contract: healthCheckContract });
