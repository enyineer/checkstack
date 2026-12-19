import { z } from "zod";
import {
  defineForm,
  field,
  renderPreviewSummary,
  ResourceIdSchema,
} from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { BurnRateThresholdsSchema, DEPENDENCY_EXCLUSION_MODES } from "./schemas";

/**
 * The SLO objective, declared ONCE. The editor renders this form, the
 * `createObjective` / `updateObjective` contract inputs (and so the AI dry run)
 * are derived from it, and the `SLO` GitOps kind derives its spec from it with
 * `toGitOpsSpec` - the three cannot drift.
 */

/**
 * SLO rolling-window length in days. Bounded on BOTH ends: at least 1 day, and
 * at most 10 years. The upper bound is load-bearing - the engine derives window
 * boundaries with `Date(now - windowDays * 86_400_000)`, so an unbounded value
 * (the API previously accepted any positive int up to 2^53) overflows past the
 * max representable Date and produces `Invalid Date`. That row commits fine but
 * then poisons EVERY read of the system's objectives (the serializer throws
 * `RangeError: Invalid time value`), a stored cluster-wide DoS. 3650 days keeps
 * all arithmetic well inside Date and int32 range.
 */
export const SLO_MAX_WINDOW_DAYS = 3650;

/** The rolling window, stored in whole days (unchanged storage). */
export const SloWindowDaysSchema = field
  .duration({
    label: "Rolling window",
    description: "The period the target is measured over, rolling forward every day.",
    storedAs: "d",
    presets: ["7d", "28d", "30d", "90d"],
    min: "1d",
    max: `${SLO_MAX_WINDOW_DAYS}d`,
    section: "objective",
  })
  .int("Window must be a whole number of days");

/** The plain-language line shown above Save and on the AI confirm card. */
export const SLO_SUMMARY_TEMPLATE =
  "{input.target}% of checks healthy over {input.windowDays} days";

/** "99.9% of checks healthy over 30 days" for a (partial) objective. */
export function sloObjectiveSummary(value: {
  target?: number;
  windowDays?: number;
}): string {
  return renderPreviewSummary({ template: SLO_SUMMARY_TEMPLATE, input: value });
}

const DEFAULT_BURN_RATE_THRESHOLDS = {
  warningPercent: 50,
  criticalPercent: 80,
  fastBurnMultiplier: 5,
};

export const sloObjectiveFormSchema = z.object({
  systemId: field.resource({
    type: catalogResourceTypes.system,
    action: "manage",
    label: "System",
    description: "The system the objective is for. It cannot be changed later.",
    section: "scope",
  }),
  healthCheckConfigurationId: field
    .resource({
      type: healthCheckResourceTypes.configuration,
      // Only the checks assigned to the picked system.
      within: "systemId",
      action: "read",
      label: "Health check",
      description:
        "Measure one health check assigned to the system. Leave empty to measure the system's overall availability. It cannot be changed later.",
      section: "scope",
    })
    .optional(),
  target: field
    .percent({
      label: "Target",
      description:
        "Share of the window the system must be healthy. 99.9% allows about 43 minutes of downtime in 30 days.",
      placeholder: "99.9",
      section: "objective",
    }),
  windowDays: SloWindowDaysSchema,
  dependencyExclusion: field
    .enum(DEPENDENCY_EXCLUSION_MODES, {
      label: "Upstream outages",
      labels: {
        strict: {
          label: "Count all downtime",
          description: "Every outage counts against the error budget, whatever caused it.",
        },
        "self-only": {
          label: "Ignore upstream outages",
          description:
            "Downtime while an upstream dependency is also down does not count.",
        },
      },
      style: "cards",
      section: "budget",
    })
    .default("strict"),
  excludedDependencyIds: field
    .resource({
      type: catalogResourceTypes.system,
      action: "read",
      multiple: true,
      label: "Never count these upstream systems",
      description: "Downtime caused by these upstream systems never counts against this SLO.",
      section: "budget",
      advanced: true,
    })
    .max(200)
    .default([]),
  excludeMaintenanceWindows: field
    .boolean({
      label: "Exclude planned maintenance",
      description:
        "Downtime during scheduled or in-progress maintenance windows is subtracted from the error budget.",
      section: "budget",
    })
    .default(false),
  burnRateThresholds: field
    .ui(BurnRateThresholdsSchema, {
      label: "Burn rate alerts",
      description: "When the SLO warns about spending its error budget.",
      section: "budget",
      advanced: true,
    })
    .default(DEFAULT_BURN_RATE_THRESHOLDS),
});

export const sloObjectiveForm = defineForm(sloObjectiveFormSchema, {
  sections: [
    { id: "scope", title: "What to measure" },
    { id: "objective", title: "Objective" },
    { id: "budget", title: "Error budget" },
  ],
  summary: sloObjectiveSummary,
});

export type SloObjectiveFormValue = z.infer<typeof sloObjectiveFormSchema>;

/**
 * The same form for an EXISTING objective: the scope (system, health check)
 * is fixed at create, so the edit form has every other field.
 */
export const sloObjectiveEditForm = defineForm(
  sloObjectiveFormSchema.omit({ systemId: true, healthCheckConfigurationId: true }),
  {
    sections: [
      { id: "objective", title: "Objective" },
      { id: "budget", title: "Error budget" },
    ],
    summary: sloObjectiveSummary,
  },
);

/**
 * Input for creating a new SLO objective: the form plus `teamId`, an optional
 * hint for the create-mode team-ownership middleware
 * (`instanceAccess.create.teamIdParam`). The backend handler and service layer
 * never read `teamId` - the middleware consumes it before the handler runs and
 * writes the owning-team grant after the handler returns.
 */
export const CreateSloObjectiveInputSchema = sloObjectiveFormSchema.extend({
  /** Optional owning-team id; consumed by autoAuthMiddleware, ignored by the handler. */
  teamId: ResourceIdSchema.optional().describe(
    "Id of the team that owns the new objective.",
  ),
});
export type CreateSloObjectiveInput = z.infer<typeof CreateSloObjectiveInputSchema>;

/** The form fields an update may change (the scope is fixed at create). */
const updatable = sloObjectiveFormSchema.omit({
  systemId: true,
  healthCheckConfigurationId: true,
}).shape;

/**
 * Input for updating an existing SLO objective: every editable form field,
 * optional and WITHOUT the form defaults (an omitted field keeps its value).
 */
export const UpdateSloObjectiveInputSchema = z.object({
  id: ResourceIdSchema.describe("Id of the objective to change."),
  target: updatable.target.optional(),
  windowDays: updatable.windowDays.optional(),
  dependencyExclusion: updatable.dependencyExclusion.unwrap().optional(),
  excludedDependencyIds: updatable.excludedDependencyIds.unwrap().optional(),
  excludeMaintenanceWindows: updatable.excludeMaintenanceWindows.unwrap().optional(),
  burnRateThresholds: updatable.burnRateThresholds.unwrap().optional(),
});
export type UpdateSloObjectiveInput = z.infer<typeof UpdateSloObjectiveInputSchema>;
