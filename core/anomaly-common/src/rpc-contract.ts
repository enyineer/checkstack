import {
  createClientDefinition,
  proc,
  ResourceIdSchema,
  partialUpdate,
} from "@checkstack/common";
import { z } from "zod";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
} from "@checkstack/healthcheck-common";
import { pluginMetadata } from "./plugin-metadata";
import { AnomalyStateSchema, AnomalySettingsSchema, PartialAnomalySettingsSchema, AnomalyKindSchema } from "./schema";
import { anomalyAccess } from "./access";

export const AnomalyDtoSchema = z.object({
  id: z.string(),
  systemId: z.string(),
  configurationId: z.string(),
  /**
   * Environment this anomaly was detected for. null = the env-less slice (no
   * environment membership). Part of the anomaly's identity: an anomaly for a
   * check in environment A is a distinct row from the same check in environment
   * B. Surfaced so the frontend can render an environment pill and disambiguate
   * two envs of the same field.
   */
  environmentId: z.string().nullable(),
  fieldPath: z.string(),
  kind: AnomalyKindSchema,
  state: AnomalyStateSchema,
  direction: z.enum(["above", "below", "changed"]),
  baselineValue: z.number().nullable(),
  baselineStdDev: z.number().nullable(),
  observedValue: z.string(),
  deviation: z.number(),
  suspiciousRunCount: z.number(),
  confirmationThreshold: z.number(),
  startedAt: z.string(),
  confirmedAt: z.string().nullable(),
  recoveredAt: z.string().nullable(),
  suppressedAt: z.string().nullable(),
  suppressedValue: z.number().nullable(),
  suppressedBaseline: z.number().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
});

export type AnomalyDto = z.infer<typeof AnomalyDtoSchema>;

export const AnomalyBaselineDtoSchema = z.object({
  id: z.string(),
  systemId: z.string(),
  configurationId: z.string(),
  /**
   * Environment this baseline was computed for. null = the env-less slice (no
   * environment membership). Surfaced so the frontend can keep the env-scoped
   * drawer's chart on the clicked env's baseline only.
   */
  environmentId: z.string().nullable(),
  fieldPath: z.string(),
  mean: z.number(),
  stdDev: z.number(),
  trendSlope: z.number(),
  sampleCount: z.number(),
  computedAt: z.string(),
  dominantValue: z.string().nullable(),
  dominantRatio: z.number().nullable(),
});

export type AnomalyBaselineDto = z.infer<typeof AnomalyBaselineDtoSchema>;

/**
 * A user-scoped mute on anomaly notifications. Empty `fieldPath` means the
 * entire system is muted; non-empty means just that one field.
 */
export const AnomalyNotificationMuteDtoSchema = z.object({
  systemId: z.string(),
  fieldPath: z.string(),
  mutedAt: z.string(),
});

/**
 * Schema for a VersionedRecord wrapper used in RPC transport.
 * Wraps the data with version metadata for backward-compatible schema evolution.
 */
const VersionedAnomalySettingsSchema = z.object({
  version: z.number(),
  data: AnomalySettingsSchema,
  migratedAt: z.date().optional(),
  originalVersion: z.number().optional(),
});

const VersionedPartialAnomalySettingsSchema = z.object({
  version: z.number(),
  data: PartialAnomalySettingsSchema,
  migratedAt: z.date().optional(),
  originalVersion: z.number().optional(),
});

/**
 * One page of the anomaly feed (the Anomalies page "Detected" tab). Rows are
 * ordered newest first by `startedAt`, ties broken by id; `nextCursor` is an
 * opaque token for the following page (null on the last page).
 */
export const AnomalyPageSchema = z.object({
  items: z.array(AnomalyDtoSchema),
  nextCursor: z.string().nullable(),
});
export type AnomalyPage = z.infer<typeof AnomalyPageSchema>;

/** Input of {@link anomalyContract.listAnomaliesPage}. */
export const ListAnomaliesPageInputSchema = z.object({
  /** Only anomalies of these systems (catalog system ids). Omit for all. */
  systemIds: z.array(ResourceIdSchema).max(200).optional(),
  configurationId: ResourceIdSchema.optional(),
  /** Same tristate as `getAnomalies`: omit = all, null = env-less slice only. */
  environmentId: ResourceIdSchema.nullish(),
  /** Only these states. Omit for every state. */
  states: z.array(AnomalyStateSchema).max(10).optional(),
  kind: AnomalyKindSchema.optional(),
  /** "active" (default) hides suppressed rows, "suppressed" lists only them, "all" ignores the flag. */
  suppression: z.enum(["active", "suppressed", "all"]).optional(),
  /** Only anomalies that started at or after this time. */
  startDate: z.coerce.date().optional(),
  /** Only anomalies that started at or before this time. */
  endDate: z.coerce.date().optional(),
  /** `nextCursor` of the previous page. */
  cursor: z.string().max(500).optional(),
  limit: z.number().int().min(1).max(200).default(50),
});
export type ListAnomaliesPageInput = z.infer<typeof ListAnomaliesPageInputSchema>;

/**
 * Anomaly detection settings of one health check, as listed on the Anomalies
 * page "Rules" tab: whether it has its own (template) settings, a one-line
 * summary of them, its per-system exceptions and how many anomalies are open.
 */
export const AnomalyRuleSchema = z.object({
  configurationId: z.string(),
  /** True when the check has stored settings; false = the built-in defaults. */
  hasTemplate: z.boolean(),
  enabled: z.boolean(),
  /** Short readable summary, e.g. "Enabled, 7d baseline, notifications on". */
  settingsSummary: z.string(),
  /** Systems with a per-system override, and how many settings each overrides. */
  exceptions: z.array(
    z.object({ systemId: z.string(), overriddenSettings: z.number().int() }),
  ),
  /** Open (suspicious or confirmed, not suppressed) anomalies of this check. */
  activeAnomalyCount: z.number().int(),
});
export type AnomalyRule = z.infer<typeof AnomalyRuleSchema>;

/** Counts for the Anomalies page tabs and the Monitors landing card. */
export const AnomalyCountsSchema = z.object({
  /** Confirmed anomalies that are not suppressed. */
  active: z.number().int(),
  /** Suspicious rows that are not suppressed (not yet confirmed). */
  suspicious: z.number().int(),
  /** Suppressed rows that have not recovered. */
  suppressed: z.number().int(),
});
export type AnomalyCounts = z.infer<typeof AnomalyCountsSchema>;

export const anomalyContract = {
  getAnomalies: proc({
    ai: {
      label: "List anomalies",
      effect: "read",
      callAssistant: true,
      id: "anomaly.list",
      description:
        "List detected anomalies (statistical spikes and drift). All filters are optional: call with no arguments to list every anomaly, or narrow by systemId (a system id from {{tool:catalog.listSystems}}, never a system name), state (suspicious, anomaly or recovered), kind (spike or drift) and suppression (active, suppressed or all). Each result includes the anomaly id and its systemId. There is no per-anomaly explain call, so read the returned rows directly.",
      core: true,
    },
    userType: "public",
    access: [anomalyAccess.feed.read],
    // The feed is system-attached data: the global rule gates the feature, and
    // the handler narrows every row to systems the caller can READ (a named
    // system the caller cannot read is a 403). See `accessNote`.
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "Requires the anomaly read rule AND read access on the system. With systemId, a system the caller cannot read is rejected; without it, only anomalies of readable systems are returned (team-private systems stay hidden from non-members).",
    },
  })
    .input(z.object({
      systemId: ResourceIdSchema.optional(),
      configurationId: ResourceIdSchema.optional(),
      /**
       * Optional environment filter, mirroring `getAnomalyBaselines`:
       * - `undefined` (omitted) -> anomalies for ALL environments (the widget's
       *   cross-env feed, or any caller that isn't env-scoped).
       * - `null` -> only the env-less slice (environment_id IS NULL).
       * - a string -> only that environment's anomalies.
       */
      environmentId: ResourceIdSchema.nullish(),
      state: AnomalyStateSchema.optional(),
      kind: AnomalyKindSchema.optional(),
      /**
       * Suppression filter. "active" (default) hides globally-suppressed rows,
       * "suppressed" lists only them, "all" ignores the flag.
       */
      suppression: z.enum(["active", "suppressed", "all"]).optional(),
      limit: z.number().int().min(1).max(500).default(50),
    }))
    .output(z.array(AnomalyDtoSchema)),

  listAnomaliesPage: proc({
    ai: {
      label: "Browse anomalies",
      effect: "read",
      callAssistant: true,
      description:
        "Page through detected anomalies (spikes and drift), newest first, with filters for systems, environment, states, kind, suppression and a start-time window. Pass the returned nextCursor to get the next page. System ids come from {{tool:catalog.listSystems}}; for a quick unpaged look use {{tool:anomaly.list}}.",
    },
    userType: "public",
    access: [anomalyAccess.feed.read],
    // The global rule gates the feature; the handler narrows rows to systems
    // the caller can READ (see `accessNote`).
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "Requires the anomaly read rule AND read access on each anomaly's system: anomalies of systems the caller cannot read (team-private) are never returned, even when systemIds names them.",
    },
  })
    .input(ListAnomaliesPageInputSchema)
    .output(AnomalyPageSchema),

  getAnomalyCounts: proc({
    ai: {
      label: "Get anomaly counts",
      effect: "read",
      callAssistant: true,
      description:
        "Count open anomalies: confirmed and active, suspicious, and suppressed. Optionally only for some systems (ids from {{tool:catalog.listSystems}}). Use it to answer how many anomalies are open without listing them.",
    },
    userType: "public",
    access: [anomalyAccess.feed.read],
    // The global rule gates the feature; counts only cover systems the caller
    // can READ (see `accessNote`).
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "Requires the anomaly read rule AND read access on the system: only anomalies of systems the caller can read are counted.",
    },
  })
    .input(
      z
        .object({ systemIds: z.array(ResourceIdSchema).max(200).optional() })
        .optional(),
    )
    .output(AnomalyCountsSchema),

  listAnomalyRules: proc({
    ai: {
      label: "List anomaly rules",
      effect: "read",
      callAssistant: true,
      description:
        "List which health checks have anomaly detection settings, with a short settings summary, the systems that override them (exceptions) and how many anomalies are open per check, keyed by health check configuration id. Read a check's full settings with {{tool:anomaly.getAnomalyConfig}} and change them with {{tool:anomaly.updateAnomalyConfig}}.",
    },
    userType: "authenticated",
    access: [anomalyAccess.feed.read],
    // Keyed by health check configuration: a rule is only listed when the
    // caller may READ that health check (global rule or a team grant), the
    // same parent the per-check `getAnomalyConfig` authorizes on.
    instanceAccess: { by: "parentRecord", type: healthCheckResourceTypes.configuration, action: "read", key: "rules" },
    accessNote: {
      summary:
        "Per-system exceptions and open anomaly counts cover only systems the caller can read (global catalog.system read minus team-private systems, or a team grant); a check listed only because of an unreadable system is omitted.",
    },
  })
    .input(z.object({}).optional())
    .output(z.object({ rules: z.record(z.string(), AnomalyRuleSchema) })),

  getAnomalyBaselines: proc({
    ai: {
      label: "Get the usual values of a check",
      effect: "read",
      callAssistant: true,
      description:
        "Get the learned statistical baselines (mean, standard deviation, trend) for one health check configuration on one system. The system id comes from {{tool:catalog.listSystems}} and the configuration id from {{tool:healthcheck.getConfigurations}}.",
    },
    userType: "public",
    access: [anomalyAccess.feed.read],
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "Requires the anomaly read rule AND read access on the system; a system the caller cannot read is rejected.",
    },
  })
    .input(z.object({
      systemId: ResourceIdSchema,
      configurationId: ResourceIdSchema,
      /**
       * Optional environment filter, mirroring the HealthCheckDrawer's
       * `item.environmentId` semantics:
       * - `undefined` (omitted) → return baselines for ALL environments
       *   (the single-env rollup row, or any caller that isn't env-scoped).
       * - `null` → only the env-less slice (environment_id IS NULL).
       * - a string → only that environment's baselines.
       */
      environmentId: ResourceIdSchema.nullish(),
    }))
    .output(z.array(AnomalyBaselineDtoSchema)),

  getAnomalyConfig: proc({
    ai: {
      label: "Get anomaly config",
      effect: "read",
      callAssistant: true,
      description:
        "Get the anomaly detection settings of a health check configuration. Find the configuration id with {{tool:healthcheck.getConfigurations}}.",
    },
    userType: "authenticated",
    // Viewing the detection settings of a check is health check CONFIGURATION
    // read (thresholds and sensitivity of a check), not anomaly feed manage:
    // anyone who may open the check may see how its anomaly detection is set.
    // Authorized by a READ grant on that configuration
    // (`healthcheck.healthcheck`), so a team-scoped health-check manager can
    // load the anomaly panel in the editor without a global rule.
    access: [healthCheckAccess.configuration.read],
    instanceAccess: { by: "parent", type: healthCheckResourceTypes.configuration, action: "read", idParam: "configurationId" },
  })
    .input(z.object({
      configurationId: ResourceIdSchema,
    }))
    .output(VersionedAnomalySettingsSchema),

  updateAnomalyConfig: proc({
    ai: {
      label: "Update anomaly config",
      effect: "mutate",
      description:
        "Change the anomaly detection settings of a health check configuration. An omitted field keeps its value; fieldOverrides replaces every override, so read the current ones with {{tool:anomaly.getAnomalyConfig}} first.",
    },
    userType: "authenticated",
    access: [anomalyAccess.feed.manage],
    // Writing the anomaly config requires MANAGE on the owning health-check
    // configuration (`healthcheck.healthcheck`); a team-scoped manager of that
    // check may edit its anomaly defaults without the global anomaly rule.
    instanceAccess: { by: "parent", type: healthCheckResourceTypes.configuration, action: "manage", idParam: "configurationId" },
    gitops: { kind: "Healthcheck", idParam: "configurationId" },
  })
    .route({ method: "PATCH" })
    .input(z.object({
      configurationId: ResourceIdSchema,
      config: partialUpdate(AnomalySettingsSchema),
    }))
    .output(VersionedAnomalySettingsSchema),

  getAnomalyAssignmentConfig: proc({
    ai: {
      label: "Get anomaly assignment config",
      effect: "read",
      callAssistant: true,
      description:
        "Get the per-system anomaly settings override for one health check on one system, or null when the system uses the defaults. System ids come from {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    // A per-system exception to a check's anomaly settings is part of the
    // check's configuration: read level, like `getAnomalyConfig`.
    access: [healthCheckAccess.configuration.read],
    // The per-assignment override belongs to a catalog system. Authorize by a
    // READ grant on that system (`catalog.system`) - keyed on the actual
    // team-scoped type - so a team-scoped system manager can load the panel.
    // (`idParam` on the non-team-scoped `anomaly_feed` was effectively global.)
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .input(z.object({
      systemId: ResourceIdSchema,
      configurationId: ResourceIdSchema,
    }))
    .output(VersionedPartialAnomalySettingsSchema.nullable()),

  updateAnomalyAssignmentConfig: proc({
    ai: {
      label: "Update anomaly assignment config",
      effect: "mutate",
      names: {
        configurationId: { resource: "healthcheck.healthcheck", noun: "health check" },
      },
      description:
        "Set the per-system anomaly settings override for one health check on one system. Only the fields you send are overridden; read the current override with {{tool:anomaly.getAnomalyAssignmentConfig}} first.",
    },
    userType: "authenticated",
    access: [anomalyAccess.feed.manage],
    // Writing the per-assignment override requires MANAGE on the owning catalog
    // system, so a team-scoped system manager may edit anomaly exceptions for
    // their own system without the global anomaly rule.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "manage", idParam: "systemId" },
    gitops: { kind: "System", idParam: "systemId" },
  })
    .route({ method: "PATCH" })
    .input(z.object({
      systemId: ResourceIdSchema,
      configurationId: ResourceIdSchema,
      config: PartialAnomalySettingsSchema,
    }))
    .output(VersionedPartialAnomalySettingsSchema),

  /**
   * List all anomaly-notification mutes belonging to the calling user.
   * Optionally filterable by systemId (e.g. when rendering per-system mute
   * controls inside a system detail view).
   */
  listAnomalyNotificationMutes: proc({
    ai: {
      label: "List anomaly notification mutes",
      effect: "read",
      callAssistant: true,
      description:
        "List the anomaly notification mutes of the calling user, optionally for one system.",
    },
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.optional(),
      }),
    )
    .output(z.array(AnomalyNotificationMuteDtoSchema)),

  /**
   * Mute anomaly notifications for the calling user. Pass an empty
   * `fieldPath` to mute the entire system; otherwise mutes only the
   * specific field. Idempotent.
   */
  muteAnomalyNotification: proc({
    ai: {
      label: "Mute anomaly notification",
      effect: "mutate",
      description:
        "Mute anomaly notifications for the calling user, for a whole system (empty fieldPath) or one field. Does not change detection or the feed.",
    },
    userType: "user",
    // PERSONAL state (only the caller's own notifications), so it stays at the
    // view level: anyone who sees a system's anomalies may mute them for
    // themselves. Not an operate action.
    access: [anomalyAccess.feed.read],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        fieldPath: z.string().max(500).default(""),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Globally suppress an anomaly row so it disappears from the active feed
   * until the metric "changes again". Suppression is per-row (not per-user)
   * and lives in shared Postgres so every pod sees the same active set.
   * Gated by `feed.operate`. Idempotent.
   */
  suppressAnomaly: proc({
    ai: {
      label: "Ignore anomaly",
      effect: "mutate",
      names: {
        anomalyId: { noun: "anomaly", read: { procedure: "listAnomaliesPage", paging: "cursor", input: { suppression: "all", limit: 200 }, items: "items", label: "of {current.fieldPath}" } },
      },
      description:
        "Suppress an anomaly for everyone so it leaves the active feed until the metric changes again. Get the anomaly id and its system id from {{tool:anomaly.list}}.",
    },
    userType: "authenticated",
    // OPERATE: suppressing is acting on an existing anomaly, not changing
    // detection settings. The anomaly feed type has no grants of its own, so
    // the per-system decision is READ on the anomaly's system; the own operate
    // rule is held globally, or satisfied by the Responder role (or higher) of
    // a team on the system.
    access: [anomalyAccess.feed.operate],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        anomalyId: ResourceIdSchema,
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Manually clear suppression on an anomaly row, returning it to the active
   * feed. Gated by `feed.operate`. Idempotent.
   */
  unsuppressAnomaly: proc({
    ai: {
      label: "Unsuppress anomaly",
      effect: "mutate",
      names: {
        anomalyId: { noun: "anomaly", read: { procedure: "listAnomaliesPage", paging: "cursor", input: { suppression: "all", limit: 200 }, items: "items", label: "of {current.fieldPath}" } },
      },
      description:
        "Return a suppressed anomaly to the active feed. Get the anomaly id and its system id from {{tool:anomaly.list}} with suppression set to suppressed.",
    },
    userType: "authenticated",
    // OPERATE: suppressing is acting on an existing anomaly, not changing
    // detection settings. The anomaly feed type has no grants of its own, so
    // the per-system decision is READ on the anomaly's system; the own operate
    // rule is held globally, or satisfied by the Responder role (or higher) of
    // a team on the system.
    access: [anomalyAccess.feed.operate],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        anomalyId: ResourceIdSchema,
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Remove a mute previously created via muteAnomalyNotification. No-op if
   * no matching record exists.
   */
  unmuteAnomalyNotification: proc({
    ai: {
      label: "Unmute anomaly notification",
      effect: "mutate",
      description:
        "Remove an anomaly notification mute of the calling user. Does nothing when no matching mute exists.",
    },
    userType: "user",
    // PERSONAL state (only the caller's own notifications), so it stays at the
    // view level: anyone who sees a system's anomalies may mute them for
    // themselves. Not an operate action.
    access: [anomalyAccess.feed.read],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema,
        fieldPath: z.string().max(500).default(""),
      }),
    )
    .output(z.object({ success: z.boolean() })),
};

export const AnomalyApi = createClientDefinition({ plugin: pluginMetadata, contract: anomalyContract });
