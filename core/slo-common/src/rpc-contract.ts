import { catalogResourceTypes } from "@checkstack/catalog-common";
import { z } from "zod";
import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { sloAccess, sloResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  SloObjectiveSchema,
  SloStatusSchema,
  SloDowntimeEventSchema,
  SloDailySnapshotSchema,
  SloStreakSchema,
  SloAchievementSchema,
} from "./schemas";
import {
  CreateSloObjectiveInputSchema,
  UpdateSloObjectiveInputSchema,
  SLO_MAX_WINDOW_DAYS,
  SLO_SUMMARY_TEMPLATE,
} from "./form";

export const sloContract = {
  // ==========================================================================
  // SLO OBJECTIVE MANAGEMENT
  // ==========================================================================

  /**
   * List all SLO objectives with their computed status.
   *
   * Items are `{ objective, status }` — no top-level `.id`, so `listFilter`
   * cannot be used. Per-objective gates are enforced by getObjective /
   * updateObjective / deleteObjective; this list endpoint is global.
   */
  listObjectives: proc({
    ai: {
      label: "List SLO objectives",
      effect: "read",
      callAssistant: true,
      id: "slo.listObjectives",
      description:
        "List service-level objectives with their current status and error budget, including which are missed or at risk. Use this when asked which SLO is missed or breached, or what is wrong. Pass systemIds (ids from {{tool:catalog.listSystems}}) to list only the objectives of those systems.",
      core: true,
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "global" }, // items lack top-level .id; listKey not applicable
    accessNote: {
      summary:
        "rows are narrowed to objectives the caller can read (`slo.slo` read) on catalog systems the caller can read; team-private SLOs and systems are omitted.",
    },
  })
    .input(
      z
        .object({
          systemIds: z
            .array(ResourceIdSchema)
            .max(500)
            .optional()
            .describe(
              "Only the objectives of these systems. Omit for every system the caller can read; an empty list matches nothing.",
            ),
        })
        .optional(),
    )
    .output(
      z.object({
        objectives: z.array(
          z.object({
            objective: SloObjectiveSchema,
            status: SloStatusSchema,
          }),
        ),
      }),
    ),

  /**
   * Get a single SLO objective with full status and attribution.
   * Grants are keyed by objective id (`resourceType="slo.slo"`,
   * `resourceId={objective.id}`). The `id` input field matches that
   * resourceId directly, so `idParam: "id"` is correct.
   */
  getObjective: proc({
    ai: {
      label: "Get SLO objective",
      effect: "read",
      callAssistant: true,
      description:
        "Get one service-level objective with its target, current status and error budget attribution. Find the objective id with {{tool:slo.listObjectives}}.",
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "id", idParam: "id" },
    accessNote: {
      summary:
        "ADDITIONALLY requires read access on the objective's system: an objective of a team-private system the caller cannot read is treated as unknown (null / empty).",
    },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(
      z
        .object({
          objective: SloObjectiveSchema,
          status: SloStatusSchema,
        })
        .nullable(),
    ),

  /**
   * Get SLOs for a specific system (for badge display).
   * Scoped via the catalog.system parent grant keyed by `systemId`.
   */
  getObjectivesForSystem: proc({
    ai: {
      label: "Get SLO objectives for system",
      effect: "read",
      callAssistant: true,
      description:
        "List the service-level objectives of one system with their current status. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" }, // scoped to a single system
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(
      z.array(
        z.object({
          objective: SloObjectiveSchema,
          status: SloStatusSchema,
        }),
      ),
    ),

  /**
   * Bulk fetch SLO statuses for multiple systems (dashboard, avoid N+1).
   * Output `{ systems: Record<systemId, _> }` — scoped via catalog.system
   * parent grants, one entry per system the caller may read.
   */
  getBulkObjectivesForSystems: proc({
    ai: {
      label: "Get SLO objectives for systems",
      effect: "read",
      callAssistant: true,
      description:
        "List the service-level objectives with status for several systems at once, keyed by system id. System ids come from {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "systems" }, // record keyed by systemId
  })
    .route({ method: "POST" })
    .input(z.object({ systemIds: z.array(ResourceIdSchema).max(1000) }))
    .output(
      z.object({
        systems: z.record(
          z.string(),
          z.array(
            z.object({
              objective: SloObjectiveSchema,
              status: SloStatusSchema,
            }),
          ),
        ),
      }),
    ),

  /**
   * Create a new SLO objective.
   *
   * Opts in to create-mode team ownership: `instanceAccess.create` tells
   * autoAuthMiddleware to (a) honor an optional `teamId` input field as the
   * requested owning team, and (b) write a team-scoped grant for the newly
   * created objective using the `id` returned in the response.
   * Grants are keyed `slo.slo / <objective.id>`, matching the idParam used by
   * getObjective / updateObjective / deleteObjective.
   */
  createObjective: proc({
    docs: {
      summary: "Create an SLO objective for a system",
      sideEffects: [
        "Stores the objective with its streak row in one transaction.",
        "If the system is already down, opens an initial downtime event right away.",
        "Computes the status, drops the SLO caches and broadcasts a realtime SLO status signal.",
      ],
      notes: [
        "Post-commit steps are best effort: a failure there is logged and never turns the committed create into an error.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create SLO objective",
      effect: "mutate",
      description:
        "Create a service-level objective for a system (a target percentage over a rolling window, based on its health checks). The system id comes from {{tool:catalog.listSystems}}; to measure one health check only, pass a check assigned to that system ({{tool:healthcheck.getSystemAssociations}}).",
      preview: {
        summary: `Create SLO: ${SLO_SUMMARY_TEMPLATE}[ for health check {input.healthCheckConfigurationId}].`,
      },
    },
    userType: "authenticated",
    access: [sloAccess.slo.manage],
    // System-scoped: anyone who can MANAGE the target system may define an
    // SLO for it, even without the global `slo.manage` rule (the result
    // stays globally readable). Falls back to a per-type create-capability
    // grant when no parent gate matches, matching incident/maintenance.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id", parent: { type: catalogResourceTypes.system, idParam: "systemId" } },
  })
    .input(CreateSloObjectiveInputSchema)
    .output(SloObjectiveSchema),

  /**
   * Update an existing SLO objective.
   * Scoped by the objective's own grant (`idParam: "id"` matches
   * `resourceType="slo.slo"`, `resourceId={objective.id}`).
   */
  updateObjective: proc({
    docs: {
      summary: "Change an SLO objective's target, window or settings",
      sideEffects: [
        "Stores the change, reconciles downtime for the new settings, recomputes the status, drops the SLO caches and broadcasts a realtime SLO status signal.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No objective has this id." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update SLO objective",
      effect: "mutate",
      description:
        "Change an existing service-level objective. Omitted fields keep their value. Find the objective id with {{tool:slo.listObjectives}}.",
      preview: {
        summary: "Update SLO for system {current.objective.systemId}.",
        current: {
          procedure: "getObjective",
          args: { id: "id" },
          notFound: "No SLO objective has this id. Find ids with slo.listObjectives.",
        },
        diff: {
          "objective.target": "target",
          "objective.windowDays": "windowDays",
          "objective.dependencyExclusion": "dependencyExclusion",
          "objective.excludedDependencyIds": "excludedDependencyIds",
          "objective.excludeMaintenanceWindows": "excludeMaintenanceWindows",
          "objective.burnRateThresholds": "burnRateThresholds",
        },
      },
    },
    userType: "authenticated",
    access: [sloAccess.slo.manage],
    instanceAccess: { by: "id", idParam: "id" },
    gitops: { kind: "SLO", idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(UpdateSloObjectiveInputSchema)
    .output(SloObjectiveSchema),

  /**
   * Delete an SLO objective and all associated data.
   * Scoped by the objective's own grant (`idParam: "id"` matches
   * `resourceType="slo.slo"`, `resourceId={objective.id}`).
   */
  deleteObjective: proc({
    docs: {
      summary: "Delete an SLO objective",
      sideEffects: [
        "Deletes the objective and drops its cached status for the system.",
      ],
      notes: [
        "Returns `success: false` when it does not exist.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete SLO objective",
      effect: "destructive",
      description:
        "Delete a service-level objective together with its downtime events, daily snapshots and history. Find the objective id with {{tool:slo.listObjectives}}.",
    },
    userType: "authenticated",
    access: [sloAccess.slo.manage],
    instanceAccess: { by: "id", idParam: "id" },
    gitops: { kind: "SLO", idParam: "id" },
    deletes: { resourceType: sloResourceTypes.slo, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  // ==========================================================================
  // DOWNTIME EVENTS & DAILY SNAPSHOTS
  // ==========================================================================

  /**
   * Get recent downtime events for an SLO objective.
   * Scoped by the objective's own grant (`idParam: "objectiveId"` matches
   * `resourceType="slo.slo"`, `resourceId={objective.id}`).
   */
  getDowntimeEvents: proc({
    ai: {
      label: "Get SLO downtime events",
      effect: "read",
      callAssistant: true,
      description:
        "List the most recent downtime events that consumed an objective's error budget. Find the objective id with {{tool:slo.listObjectives}}.",
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "id", idParam: "objectiveId" },
    accessNote: {
      summary:
        "ADDITIONALLY requires read access on the objective's system: an objective of a team-private system the caller cannot read is treated as unknown (null / empty).",
    },
  })
    .input(
      z.object({
        objectiveId: ResourceIdSchema,
        limit: z
          .number()
          .int()
          .min(1)
          .max(500)
          .default(50)
          .describe("Max events to return (1-500, default 50)."),
      }),
    )
    .output(z.object({ events: z.array(SloDowntimeEventSchema) })),

  /**
   * Get daily SLO trend data for a time range.
   * Scoped by the objective's own grant (`idParam: "objectiveId"` matches
   * `resourceType="slo.slo"`, `resourceId={objective.id}`).
   */
  getDailySnapshots: proc({
    ai: {
      label: "Get SLO daily snapshots",
      effect: "read",
      callAssistant: true,
      description:
        "Get the daily compliance trend of an objective between two dates (ISO timestamps). Find the objective id with {{tool:slo.listObjectives}}.",
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "id", idParam: "objectiveId" },
    accessNote: {
      summary:
        "ADDITIONALLY requires read access on the objective's system: an objective of a team-private system the caller cannot read is treated as unknown (null / empty).",
    },
  })
    .input(
      z.object({
        objectiveId: ResourceIdSchema,
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
      })
      .refine(
        (range) =>
          range.endDate.getTime() - range.startDate.getTime() <=
          SLO_MAX_WINDOW_DAYS * 86_400_000,
        { message: `The range can cover at most ${SLO_MAX_WINDOW_DAYS} days.`, path: ["endDate"] },
      ),
    )
    .output(z.object({ snapshots: z.array(SloDailySnapshotSchema) })),

  // ==========================================================================
  // STREAKS & ACHIEVEMENTS
  // ==========================================================================

  /**
   * Get streaks for all SLO objectives.
   * `SloStreak` items carry `objectiveId`/`systemId` but no top-level `.id`,
   * so `listFilter` cannot be used. Global until the item shape is updated.
   */
  getStreaks: proc({
    ai: {
      label: "Get SLO streaks",
      effect: "read",
      callAssistant: true,
      description:
        "List the current and best compliance streaks for all objectives the caller can see.",
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "global" }, // items lack top-level .id; listKey not applicable
    accessNote: {
      summary:
        "rows are narrowed to objectives the caller can read (`slo.slo` read) on catalog systems the caller can read; team-private SLOs and systems are omitted.",
    },
  }).output(z.object({ streaks: z.array(SloStreakSchema) })),

  /**
   * Get achievements for a specific system.
   * Scoped via the catalog.system parent grant keyed by `systemId`.
   */
  getAchievements: proc({
    ai: {
      label: "Get SLO achievements",
      effect: "read",
      callAssistant: true,
      description:
        "List the SLO achievements unlocked by one system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" }, // scoped to a single system
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(z.object({ achievements: z.array(SloAchievementSchema) })),

  /**
   * Get recent milestones across all systems (for milestone feed).
   * Cross-system aggregate with no per-system input param - global scope.
   */
  getRecentMilestones: proc({
    ai: {
      label: "Get recent SLO milestones",
      effect: "read",
      callAssistant: true,
      description:
        "List the most recent SLO achievements unlocked across all systems.",
    },
    userType: "public",
    access: [sloAccess.slo.read],
    instanceAccess: { by: "global" }, // cross-system aggregate; no systemId input to scope on
    accessNote: {
      summary:
        "milestones are narrowed to catalog systems the caller can read; team-private systems are omitted.",
    },
  })
    .input(
      z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(20)
          .describe("Max milestones to return (1-100, default 20)."),
      }),
    )
    .output(
      z.object({
        milestones: z.array(
          z.object({
            systemId: z.string(),
            systemName: z.string().optional(),
            achievement: z.string(),
            unlockedAt: z.date(),
          }),
        ),
      }),
    ),
};

export const SloApi = createClientDefinition({ plugin: pluginMetadata, contract: sloContract });
