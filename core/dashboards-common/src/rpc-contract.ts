import { z } from "zod";
import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { dashboardsAccess, dashboardsResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  CreateDashboardInputSchema,
  DashboardSchema,
  DashboardSummarySchema,
  HomeDashboardSchema,
  UpdateDashboardInputSchema,
} from "./schemas";

/** A dashboard or system id in an input: non-empty and bounded. */

/**
 * RPC contract for system dashboards.
 *
 * Dashboards only STORE layout + panel/query configuration. Panel data is
 * fetched in the browser through each data source's own plugin API, so every
 * panel query is authorized as the viewing user by the plugin that owns the
 * data - this contract never proxies data.
 */
export const dashboardsContract = {
  /**
   * Every dashboard the caller can read, across systems.
   *
   * Handler-enforced: the rows are narrowed to dashboards the caller can read
   * (global rule or team grant) on catalog systems the caller can read. Items
   * carry an `id`, but `listKey` alone cannot also require the parent system to
   * be readable, so this is `typeScoped` (the global read rule OR a team grant
   * on any dashboard) + a pure, tested filter. A team viewer without the global
   * read rule can therefore open the list and only sees what their grants allow.
   */
  listDashboards: proc({
    ai: {
      effect: "read",
      description:
        "List the dashboards you can open, with their system, title, tags and panel count.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.read],
    instanceAccess: { typeScoped: {} },
    accessNote: { summary: "rows are narrowed by `canViewDashboard`: the caller sees a dashboard when a team grant, the global manage rule, or its visibility (authenticated, one of its roles, public) allows it, and its catalog system (if any) is readable." },
  }).output(z.object({ dashboards: z.array(DashboardSummarySchema) })),

  /**
   * Dashboards of one system. The system must be readable (parent scope); the
   * rows are further narrowed to dashboards the caller can read.
   */
  listDashboardsForSystem: proc({
    ai: {
      effect: "read",
      description:
        "List the dashboards of one system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.read],
    instanceAccess: {
      parentScope: {
        resourceType: catalogResourceTypes.system,
        action: "read",
        idParam: "systemId",
      },
    },
    accessNote: { summary: "rows are narrowed by `canViewDashboard`: the caller sees a dashboard when a team grant, the global manage rule, or its visibility (authenticated, one of its roles, public) allows it, and its catalog system (if any) is readable." },
  })
    .input(z.object({ systemId: ResourceIdSchema.describe("Id of the system.") }))
    .output(z.object({ dashboards: z.array(DashboardSummarySchema) })),

  /**
   * One dashboard with its full panel layout. Handler-enforced: visibility is
   * per dashboard (team, signed-in users, roles, public), which no declarative
   * mode expresses; returns null when the caller may not view it.
   */
  getDashboard: proc({
    ai: {
      effect: "read",
      description:
        "Get one dashboard with its panels, their queries and visualization options, and its default time range. Find the dashboard id with {{tool:dashboards.listDashboards}}. Read it before changing it with {{tool:dashboards.propose}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.read],
    // The global read rule OR a team grant opens the call; visibility (team,
    // signed-in, roles, public) is decided per dashboard in the handler.
    instanceAccess: { typeScoped: {} },
    accessNote: { summary: "returns null unless `canViewDashboard` allows it: a team grant, the global manage rule, or its visibility (authenticated, one of its roles, public), and its catalog system (if any) is readable." },
  })
    .input(z.object({ id: ResourceIdSchema.describe("Id of the dashboard.") }))
    .output(DashboardSchema.nullable()),

  /**
   * Which data sources of a draft would return nothing for a guest. Used by the
   * dashboard editor when a dashboard is (about to be) published as `public`:
   * panels are queried as the visitor, so the Anonymous role must hold what
   * each data source needs. Reports, per source, the missing capabilities.
   */
  getPublicAccessGaps: proc({
    ai: {
      effect: "read",
      description:
        "Check which data sources of a dashboard would show nothing to guests when it is published publicly, and which capabilities the Anonymous role lacks for them. Pass the data source ids the panels use (from {{tool:dashboards.getBuildingBlocks}}). Run it before setting visibility to public.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.manage],
    // An editor helper reached by team-scoped dashboard builders too.
    instanceAccess: { typeScoped: {} },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        dataSourceIds: z
          .array(z.string().min(1).max(200))
          .max(100)
          .describe("Data source ids used by the dashboard's panels."),
      }),
    )
    .output(
      z.object({
        gaps: z.array(
          z.object({
            source: z.string().describe("A data source id, or `dashboards`."),
            label: z.string(),
            missing: z.array(
              z.object({
                capabilityId: z.string(),
                title: z.string(),
                publicSafe: z
                  .boolean()
                  .describe("False: it cannot be granted to the Anonymous role."),
              }),
            ),
          }),
        ),
      }),
    ),

  /**
   * A dashboard published to `public`, for viewers who are not signed in.
   * Returns null for any other visibility, so ids cannot be probed.
   */
  getPublishedDashboard: proc({
    ai: {
      effect: "read",
      description:
        "Get a dashboard that is published publicly, as a visitor who is not signed in sees it. Returns null when it is not public.",
    },
    operationType: "query",
    userType: "public",
    access: [dashboardsAccess.published],
    instanceAccess: { global: true },
    accessNote: {
      summary:
        "returns the dashboard only when its visibility is `public` and its catalog system (if any) is readable by the caller; null otherwise.",
    },
  })
    .input(z.object({ id: ResourceIdSchema.describe("Id of the dashboard.") }))
    .output(DashboardSchema.nullable()),

  /**
   * Create a dashboard for a system. Anyone who can MANAGE the system may add
   * a dashboard to it, as can holders of the global manage rule or a team
   * create grant. The owning-team grant is written for the returned id.
   */
  createDashboard: proc({
    docs: {
      summary: "Create a dashboard from a full definition",
      sideEffects: [
        "Stores the dashboard and writes an owning-team grant for the creator's team.",
      ],
      notes: [
        "Agents draft dashboards with `dashboards.propose`, which validates every panel against the registered data sources and visualizations first.",
      ],
      idempotent: false,
    },
    // Agents draft dashboards through `dashboards.propose`, which validates the
    // panels against the registered data sources and visualizations first.
    ai: { coveredBy: "dashboards.propose" },
    operationType: "mutation",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.manage],
    instanceAccess: {
      create: {
        teamIdParam: "teamId",
        idField: "id",
        parent: {
          resourceType: catalogResourceTypes.system,
          idParam: "systemId",
        },
      },
    },
  })
    .input(CreateDashboardInputSchema)
    .output(DashboardSchema),

  /** Update a dashboard (title, tags, panels, settings). */
  updateDashboard: proc({
    docs: {
      summary: "Change a dashboard's title, scope or panels",
      notes: [
        "Agents change dashboards with `dashboards.propose`, which validates the whole draft first.",
      ],
      idempotent: true,
    },
    ai: { coveredBy: "dashboards.propose" },
    operationType: "mutation",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.manage],
    instanceAccess: { idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(UpdateDashboardInputSchema)
    .output(DashboardSchema),

  /** Delete a dashboard. */
  deleteDashboard: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete a dashboard and all of its panels. Find the dashboard id with {{tool:dashboards.listDashboards}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.manage],
    instanceAccess: { idParam: "id" },
    deletes: { resourceType: dashboardsResourceTypes.dashboard, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema.describe("Id of the dashboard.") }))
    .output(z.object({ success: z.boolean() })),

  /**
   * The caller's home dashboard: their personal choice, else the
   * organization-wide default, else none (the built-in layout).
   */
  getHomeDashboard: proc({
    ai: {
      effect: "read",
      description:
        "Get your home dashboard: the dashboard shown on the start page, and whether it is your own choice or the organization-wide default.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.read],
    instanceAccess: { typeScoped: {} },
    accessNote: {
      summary:
        "resolves only a dashboard the caller can read (dashboard and its catalog system); an unreadable choice falls through to the next level.",
    },
  }).output(HomeDashboardSchema),

  /** Pin a dashboard the caller can read as their own home dashboard. */
  setMyHomeDashboard: proc({
    ai: {
      effect: "mutate",
      description:
        "Use a dashboard as your own home dashboard. Find the dashboard id with {{tool:dashboards.listDashboards}}.",
    },
    operationType: "mutation",
    userType: "user",
    // Personal state: any signed-in user. The handler only lets them pin a
    // dashboard they can already view, so no rule is needed (and a team viewer
    // without the global read rule can use it).
    access: [],
    accessNote: {
      summary: "only a dashboard the caller can view (`canViewDashboard`) can be pinned.",
    },
  })
    .input(z.object({ dashboardId: ResourceIdSchema.describe("Id of the dashboard.") }))
    .output(z.object({ success: z.boolean() })),

  /** Drop the caller's personal home choice (back to the organization default). */
  resetMyHomeDashboard: proc({
    ai: {
      effect: "mutate",
      description:
        "Stop using a personal home dashboard and go back to the organization-wide default.",
    },
    operationType: "mutation",
    userType: "user",
    // Personal state: only ever touches the caller's own preference row.
    access: [],
  }).output(z.object({ success: z.boolean() })),

  /**
   * Set (or clear, with null) the organization-wide home dashboard. An admin
   * setting (its own rule): deliberately global-only, not team-scoped.
   */
  setGlobalHomeDashboard: proc({
    ai: {
      effect: "mutate",
      description:
        "Set the home dashboard everyone sees unless they picked their own, or pass null to go back to the built-in layout. Find the dashboard id with {{tool:dashboards.listDashboards}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [dashboardsAccess.home],
    instanceAccess: { global: true },
  })
    .input(z.object({
      dashboardId: ResourceIdSchema.nullable().describe(
        "Id of the dashboard, or null to clear it.",
      ),
    }))
    .output(z.object({ success: z.boolean() })),
};

export type DashboardsContract = typeof dashboardsContract;

export const DashboardsApi = createClientDefinition(
  dashboardsContract,
  pluginMetadata,
);
