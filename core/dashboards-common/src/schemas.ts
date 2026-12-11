import { z } from "zod";
import { RefreshIntervalSchema, ResourceIdSchema, TimeRangeSchema } from "@checkstack/common";

// =============================================================================
// LIMITS
// =============================================================================

/** Columns of the dashboard grid (Grafana-compatible 24-column grid). */
export const DASHBOARD_GRID_COLUMNS = 24;
/** Hard cap on panels per dashboard (keeps the stored document bounded). */
export const DASHBOARD_MAX_PANELS = 100;
/** Hard cap on queries per panel. */
export const DASHBOARD_MAX_QUERIES_PER_PANEL = 10;
/** Max panel height in grid rows. */
export const DASHBOARD_MAX_PANEL_HEIGHT = 60;

// =============================================================================
// PANELS
// =============================================================================

/** Position + size of a panel on the 24-column grid (row unit is ~30px). */
export const GridPosSchema = z.object({
  x: z.number().int().min(0).max(DASHBOARD_GRID_COLUMNS - 1),
  y: z.number().int().min(0).max(10_000),
  w: z.number().int().min(1).max(DASHBOARD_GRID_COLUMNS),
  h: z.number().int().min(1).max(DASHBOARD_MAX_PANEL_HEIGHT),
});
export type GridPos = z.infer<typeof GridPosSchema>;

/**
 * One query of a panel. `dataSourceId` names a data source contributed by a
 * plugin (e.g. `metricstream.metric`); `query` is that data source's own,
 * opaque configuration - it is validated by the data source on the frontend,
 * and only bounded here.
 */
export const PanelQuerySchema = z.object({
  /** Stable id within the panel (A, B, C, ... by convention). */
  refId: z.string().trim().min(1).max(16),
  dataSourceId: ResourceIdSchema,
  query: z.record(z.string(), z.unknown()).default({}),
  /** Optional legend/series name override for this query's series. */
  legend: z.string().trim().max(200).optional(),
  /** Hidden queries are kept in the panel but not executed. */
  hidden: z.boolean().default(false),
  /**
   * The catalog system this query reads from. Optional on a system dashboard
   * (it defaults to the dashboard's system); required in practice on a global
   * dashboard, which has no system of its own.
   */
  systemId: ResourceIdSchema.optional(),
});
export type PanelQuery = z.infer<typeof PanelQuerySchema>;

export const PanelSchema = z.object({
  /** Stable id within the dashboard. */
  id: z.string().trim().min(1).max(64),
  /** Visualization id, e.g. `dashboards.timeseries` or a plugin-contributed one. */
  type: z.string().trim().min(1).max(128),
  title: z.string().trim().max(200).default(""),
  description: z.string().trim().max(2000).optional(),
  gridPos: GridPosSchema,
  queries: z
    .array(PanelQuerySchema)
    .max(DASHBOARD_MAX_QUERIES_PER_PANEL)
    .default([]),
  /** Visualization-specific options (validated by the visualization). */
  options: z.record(z.string(), z.unknown()).default({}),
});
export type Panel = z.infer<typeof PanelSchema>;

export const DashboardSettingsSchema = z.object({
  /** The time range a viewer lands on. */
  timeRange: TimeRangeSchema.default({ from: "now-6h", to: "now" }),
  /** Default auto-refresh in seconds (0 = off). */
  refreshSeconds: RefreshIntervalSchema.default(0),
});
export type DashboardSettings = z.infer<typeof DashboardSettingsSchema>;

/**
 * Panels with ids unique within the dashboard. Duplicate ids would make the
 * layout engine merge two panels, so they are rejected at the boundary.
 */
export const PanelListSchema = z
  .array(PanelSchema)
  .max(DASHBOARD_MAX_PANELS)
  .refine((panels) => new Set(panels.map((p) => p.id)).size === panels.length, {
    message: "Panel ids must be unique within a dashboard",
  });

// =============================================================================
// DASHBOARD
// =============================================================================

/**
 * Who can view a dashboard, on top of its owning/granted teams (who always
 * can) and holders of the global dashboard manage rule:
 * - `team`: nobody else - private to the teams with a grant.
 * - `authenticated`: any signed-in user with the dashboard read permission.
 * - `roles`: signed-in users holding one of `visibleRoleIds`.
 * - `public`: anyone with the link, signed in or not (gated platform-wide by
 *   the anonymous `dashboards.published.read` rule).
 * Panel data is always fetched with the viewer's own permissions.
 */
export const DashboardVisibilitySchema = z.enum(["team", "authenticated", "roles", "public"]);
export type DashboardVisibility = z.infer<typeof DashboardVisibilitySchema>;

const VisibleRoleIdsSchema = z.array(ResourceIdSchema).max(50);

export const DashboardSummarySchema = z.object({
  id: z.string(),
  /** The owning catalog system, or null for a global (system-less) dashboard. */
  systemId: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  tags: z.array(z.string()),
  visibility: DashboardVisibilitySchema,
  visibleRoleIds: z.array(z.string()),
  panelCount: z.number().int(),
  createdBy: z.string().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type DashboardSummary = z.infer<typeof DashboardSummarySchema>;

export const DashboardSchema = DashboardSummarySchema.omit({
  panelCount: true,
}).extend({
  panels: z.array(PanelSchema),
  settings: DashboardSettingsSchema,
});
export type Dashboard = z.infer<typeof DashboardSchema>;

const TitleSchema = z.string().trim().min(1).max(160);
const DescriptionSchema = z.string().trim().max(2000);
const TagsSchema = z.array(z.string().trim().min(1).max(40)).max(20);

export const CreateDashboardInputSchema = z.object({
  systemId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe(
      "The catalog system the dashboard belongs to. Omit for a global dashboard (for example an overview pinned to Home) whose panels each pick their own system.",
    ),
  title: TitleSchema.describe("Dashboard title"),
  description: DescriptionSchema.optional().describe("What the dashboard shows"),
  tags: TagsSchema.default([]).describe("Short labels for filtering"),
  panels: PanelListSchema.default([]).describe(
    "The panels of the dashboard, placed on the 24-column grid",
  ),
  visibility: DashboardVisibilitySchema.default("authenticated").describe(
    "Who can view it besides its teams: team, authenticated, roles or public",
  ),
  visibleRoleIds: VisibleRoleIdsSchema.default([]).describe(
    "Role ids that may view it when visibility is roles",
  ),
  settings: DashboardSettingsSchema.default({
    timeRange: { from: "now-6h", to: "now" },
    refreshSeconds: 0,
  }),
  /**
   * Optional owning team for the create-mode team-ownership middleware
   * (`instanceAccess.create.teamIdParam`). Not persisted by the handler.
   */
  teamId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe(
      "Id of the team that owns the new dashboard. Required for callers who hold a team grant instead of the global rule.",
    ),
});
export type CreateDashboardInput = z.infer<typeof CreateDashboardInputSchema>;

export const UpdateDashboardInputSchema = z.object({
  id: ResourceIdSchema.describe("Id of the dashboard to change."),
  title: TitleSchema.optional().describe("New dashboard title"),
  description: DescriptionSchema.nullable()
    .optional()
    .describe("New description, or null to clear it"),
  tags: TagsSchema.optional().describe("New tags (replace the old ones)"),
  panels: PanelListSchema.optional().describe(
    "New panels (replace the whole layout)",
  ),
  settings: DashboardSettingsSchema.optional().describe(
    "New default time range and refresh interval",
  ),
  visibility: DashboardVisibilitySchema.optional().describe(
    "Who can view it besides its teams: team, authenticated, roles or public",
  ),
  visibleRoleIds: VisibleRoleIdsSchema.optional().describe(
    "Role ids that may view it when visibility is roles",
  ),
});
export type UpdateDashboardInput = z.infer<typeof UpdateDashboardInputSchema>;

/**
 * Portable export format (download / import / copy between systems). Carries
 * no ids that bind it to a particular system or owner.
 */
export const DashboardExportSchema = z.object({
  schemaVersion: z.literal(1),
  title: TitleSchema,
  description: DescriptionSchema.optional(),
  tags: TagsSchema.default([]),
  panels: PanelListSchema,
  settings: DashboardSettingsSchema,
});
export type DashboardExport = z.infer<typeof DashboardExportSchema>;

/** Build the portable export document of a dashboard. */
export function toDashboardExport({
  dashboard,
}: {
  dashboard: Pick<
    Dashboard,
    "title" | "description" | "tags" | "panels" | "settings"
  >;
}): DashboardExport {
  return {
    schemaVersion: 1,
    title: dashboard.title,
    description: dashboard.description ?? undefined,
    tags: dashboard.tags,
    panels: dashboard.panels,
    settings: dashboard.settings,
  };
}

// =============================================================================
// HOME PINS
// =============================================================================

/** Hard cap on dashboards pinned to Home per list (yours or the default). */
export const HOME_MAX_PINS = 20;

/**
 * Where the dashboards on the caller's Home come from: their own pin list
 * (even an empty one), the organization's default pins (they never made their
 * own), or neither (Home shows no dashboard).
 */
export const HomePinsSourceSchema = z.enum(["user", "global", "none"]);
export type HomePinsSource = z.infer<typeof HomePinsSourceSchema>;

export const HomePinsSchema = z.object({
  source: HomePinsSourceSchema,
  /**
   * The dashboards Home shows below the triage list, in order. Pins the caller
   * cannot open (any more) are left out.
   */
  dashboards: z.array(DashboardSummarySchema),
  /** The organization's default pins the caller can open, in order. */
  globalDashboards: z.array(DashboardSummarySchema),
});
export type HomePins = z.infer<typeof HomePinsSchema>;

export const SetHomePinsInputSchema = z.object({
  dashboardIds: z
    .array(ResourceIdSchema)
    .max(HOME_MAX_PINS)
    .describe(
      "Ids of the dashboards to pin, in the order Home shows them. Replaces the whole list; an empty list pins nothing.",
    ),
});
export type SetHomePinsInput = z.infer<typeof SetHomePinsInputSchema>;

// =============================================================================
// WIDGET PANELS
// =============================================================================

/**
 * Panel type of a **widget**: a self-contained section contributed to the
 * platform's `DashboardSlot` (welcome, system health, announcements, ...),
 * placed on a dashboard grid. A widget fetches its own data and takes no
 * queries; `options.widgetId` names the slot extension.
 */
export const DASHBOARD_WIDGET_PANEL_TYPE = "dashboards.widget";

export const WidgetPanelOptionsSchema = z.object({
  /** The `DashboardSlot` extension id, e.g. `dashboard.system-health`. */
  widgetId: z.string().default(""),
  /**
   * `auto` sizes the cell to the widget's content in view mode (rows stay
   * aligned); `fixed` keeps the height you resized it to, and the widget
   * scrolls inside.
   */
  height: z.enum(["auto", "fixed"]).default("auto"),
});
export type WidgetPanelOptions = z.infer<typeof WidgetPanelOptionsSchema>;
