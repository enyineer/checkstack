import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { defineDashboardDataSourceSpec } from "@checkstack/dashboards-common";
import { sloCapabilities } from "./capabilities";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The `slo.objectives` dashboard data source, shared by the frontend (renders
 * it) and the backend (describes it to AI agents, validates drafts).
 */

export const SloQueryModeSchema = z.enum(["status", "availability", "budget"]);
export type SloQueryMode = z.infer<typeof SloQueryModeSchema>;

export const SloObjectivesQuerySchema = z.object({
  mode: SloQueryModeSchema.default("status"),
  /** "" = every objective of the dashboard's system. */
  objectiveId: z.string().default(""),
});
export type SloObjectivesQuery = z.infer<typeof SloObjectivesQuerySchema>;

export const SLO_MODE_LABELS: Record<SloQueryMode, string> = {
  status: "Status",
  availability: "Availability",
  budget: "Error budget remaining",
};

/** `slo.objectives`: SLO status table or daily availability / budget trends. */
export const sloObjectivesDataSourceSpec =
  defineDashboardDataSourceSpec<SloObjectivesQuery>({
    plugin: pluginMetadata,
    id: "objectives",
    label: "SLOs",
    description:
      "Status, availability and error budget of the system's service-level objectives",
    produces: ["table", "timeseries"],
    query: new Versioned({ version: 1, schema: SloObjectivesQuerySchema }),
    requiredFields: [],
    requiredCapabilities: [sloCapabilities.viewSlos.id],
    ai: {
      useFor:
        "Whether a system meets its service-level objectives: current status (mode status -> dashboards.status), daily availability or remaining error budget (-> dashboards.timeseries or dashboards.stat).",
      howToFill:
        "mode: status, availability or budget. objectiveId: \"\" for every objective of the system, or one id from {{tool:slo.getObjectivesForSystem}}.",
      exampleQuery: { mode: "status", objectiveId: "" },
      visualizations: ["dashboards.status", "dashboards.timeseries", "dashboards.stat", "dashboards.table"],
    },
  });
