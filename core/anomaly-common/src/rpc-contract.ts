import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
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

export type AnomalyNotificationMuteDto = z.infer<
  typeof AnomalyNotificationMuteDtoSchema
>;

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

export const anomalyContract = {
  getAnomalies: proc({
    ai: {
      effect: "read",
      name: "anomaly.list",
      description:
        "List detected anomalies (statistical spikes and drift). All filters are optional: call with no arguments to list every anomaly, or narrow by systemId (a system id from {{tool:catalog.listSystems}}, never a system name), state (suspicious, anomaly or recovered), kind (spike or drift) and suppression (active, suppressed or all). Each result includes the anomaly id and its systemId. There is no per-anomaly explain call, so read the returned rows directly.",
      core: true,
    },
    operationType: "query",
    userType: "public",
    access: [anomalyAccess.feed.read],
    instanceAccess: { idParam: "systemId" },
  })
    .input(z.object({
      systemId: z.string().optional(),
      configurationId: z.string().optional(),
      /**
       * Optional environment filter, mirroring `getAnomalyBaselines`:
       * - `undefined` (omitted) -> anomalies for ALL environments (the widget's
       *   cross-env feed, or any caller that isn't env-scoped).
       * - `null` -> only the env-less slice (environment_id IS NULL).
       * - a string -> only that environment's anomalies.
       */
      environmentId: z.string().nullish(),
      state: AnomalyStateSchema.optional(),
      kind: AnomalyKindSchema.optional(),
      /**
       * Suppression filter. "active" (default) hides globally-suppressed rows,
       * "suppressed" lists only them, "all" ignores the flag.
       */
      suppression: z.enum(["active", "suppressed", "all"]).optional(),
      limit: z.number().optional().default(50),
    }))
    .output(z.array(AnomalyDtoSchema)),

  getAnomalyBaselines: proc({
    ai: {
      effect: "read",
      description:
        "Get the learned statistical baselines (mean, standard deviation, trend) for one health check configuration on one system. The system id comes from {{tool:catalog.listSystems}} and the configuration id from {{tool:healthcheck.getConfigurations}}.",
    },
    operationType: "query",
    userType: "public",
    access: [anomalyAccess.feed.read],
    instanceAccess: { idParam: "systemId" },
  })
    .input(z.object({
      systemId: z.string(),
      configurationId: z.string(),
      /**
       * Optional environment filter, mirroring the HealthCheckDrawer's
       * `item.environmentId` semantics:
       * - `undefined` (omitted) → return baselines for ALL environments
       *   (the single-env rollup row, or any caller that isn't env-scoped).
       * - `null` → only the env-less slice (environment_id IS NULL).
       * - a string → only that environment's baselines.
       */
      environmentId: z.string().nullish(),
    }))
    .output(z.array(AnomalyBaselineDtoSchema)),

  getAnomalyConfig: proc({
    ai: {
      effect: "read",
      description:
        "Get the anomaly detection settings of a health check configuration. Find the configuration id with {{tool:healthcheck.getConfigurations}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [anomalyAccess.feed.manage],
    // The anomaly config is a child of a health-check configuration. Authorize
    // by a READ grant on that configuration (`healthcheck.healthcheck`) so a
    // team-scoped health-check manager can load the anomaly panel in the editor
    // without holding the global anomaly rule (anomaly_feed is not team-scoped).
    instanceAccess: {
      parentScope: {
        resourceType: healthCheckResourceTypes.configuration,
        action: "read",
        idParam: "configurationId",
      },
    },
  })
    .input(z.object({
      configurationId: z.string(),
    }))
    .output(VersionedAnomalySettingsSchema),

  updateAnomalyConfig: proc({
    ai: {
      effect: "mutate",
      description:
        "Replace the anomaly detection settings of a health check configuration. Read the current settings with {{tool:anomaly.getAnomalyConfig}} first and send the complete object back.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [anomalyAccess.feed.manage],
    // Writing the anomaly config requires MANAGE on the owning health-check
    // configuration (`healthcheck.healthcheck`); a team-scoped manager of that
    // check may edit its anomaly defaults without the global anomaly rule.
    instanceAccess: {
      parentScope: {
        resourceType: healthCheckResourceTypes.configuration,
        action: "manage",
        idParam: "configurationId",
      },
    },
  })
    .route({ method: "PATCH" })
    .input(z.object({
      configurationId: z.string(),
      config: AnomalySettingsSchema,
    }))
    .output(VersionedAnomalySettingsSchema),

  getAnomalyAssignmentConfig: proc({
    ai: {
      effect: "read",
      description:
        "Get the per-system anomaly settings override for one health check on one system, or null when the system uses the defaults. System ids come from {{tool:catalog.listSystems}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [anomalyAccess.feed.manage],
    // The per-assignment override belongs to a catalog system. Authorize by a
    // READ grant on that system (`catalog.system`) - keyed on the actual
    // team-scoped type - so a team-scoped system manager can load the panel.
    // (`idParam` on the non-team-scoped `anomaly_feed` was effectively global.)
    instanceAccess: {
      parentScope: {
        resourceType: catalogResourceTypes.system,
        action: "read",
        idParam: "systemId",
      },
    },
  })
    .input(z.object({
      systemId: z.string(),
      configurationId: z.string(),
    }))
    .output(VersionedPartialAnomalySettingsSchema.nullable()),

  updateAnomalyAssignmentConfig: proc({
    ai: {
      effect: "mutate",
      description:
        "Set the per-system anomaly settings override for one health check on one system. Only the fields you send are overridden; read the current override with {{tool:anomaly.getAnomalyAssignmentConfig}} first.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [anomalyAccess.feed.manage],
    // Writing the per-assignment override requires MANAGE on the owning catalog
    // system, so a team-scoped system manager may edit anomaly exceptions for
    // their own system without the global anomaly rule.
    instanceAccess: {
      parentScope: {
        resourceType: catalogResourceTypes.system,
        action: "manage",
        idParam: "systemId",
      },
    },
  })
    .route({ method: "PATCH" })
    .input(z.object({
      systemId: z.string(),
      configurationId: z.string(),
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
      effect: "read",
      description:
        "List the anomaly notification mutes of the calling user, optionally for one system.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        systemId: z.string().optional(),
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
      effect: "mutate",
      description:
        "Mute anomaly notifications for the calling user, for a whole system (empty fieldPath) or one field. Does not change detection or the feed.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
    instanceAccess: { idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: z.string(),
        fieldPath: z.string().default(""),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Globally suppress an anomaly row so it disappears from the active feed
   * until the metric "changes again". Suppression is per-row (not per-user)
   * and lives in shared Postgres so every pod sees the same active set.
   * Gated by `feed.manage`. Idempotent.
   */
  suppressAnomaly: proc({
    ai: {
      effect: "mutate",
      description:
        "Suppress an anomaly for everyone so it leaves the active feed until the metric changes again. Get the anomaly id and its system id from {{tool:anomaly.list}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [anomalyAccess.feed.manage],
    instanceAccess: { idParam: "systemId" },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemId: z.string(),
        anomalyId: z.string(),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Manually clear suppression on an anomaly row, returning it to the active
   * feed. Gated by `feed.manage`. Idempotent.
   */
  unsuppressAnomaly: proc({
    ai: {
      effect: "mutate",
      description:
        "Return a suppressed anomaly to the active feed. Get the anomaly id and its system id from {{tool:anomaly.list}} with suppression set to suppressed.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [anomalyAccess.feed.manage],
    instanceAccess: { idParam: "systemId" },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemId: z.string(),
        anomalyId: z.string(),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Remove a mute previously created via muteAnomalyNotification. No-op if
   * no matching record exists.
   */
  unmuteAnomalyNotification: proc({
    ai: {
      effect: "mutate",
      description:
        "Remove an anomaly notification mute of the calling user. Does nothing when no matching mute exists.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
    instanceAccess: { idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: z.string(),
        fieldPath: z.string().default(""),
      }),
    )
    .output(z.object({ success: z.boolean() })),
};

export type AnomalyContract = typeof anomalyContract;

export const AnomalyApi = createClientDefinition(
  anomalyContract,
  pluginMetadata
);
