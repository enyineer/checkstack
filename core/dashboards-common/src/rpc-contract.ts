import { z } from "zod";
import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { dashboardsAccess, dashboardsResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  CreateDashboardInputSchema,
  DashboardSchema,
  DashboardSummarySchema,
  HomePinsSchema,
  SetHomePinsInputSchema,
  UpdateDashboardInputSchema,
} from "./schemas";
import { dashboardsAiTools } from "./ai-tools";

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
   * carry an `id`, but `listFilter` alone cannot also require the parent system to
   * be readable, so this is `type-scoped` (the global read rule OR a team grant
   * on any dashboard) + a pure, tested filter. A team viewer without the global
   * read rule can therefore open the list and only sees what their grants allow.
   */
  listDashboards: proc({
    ai: {
      label: "List dashboards",
      effect: "read",
      description:
        "List the dashboards you can open, with their system, title, tags and panel count.",
    },
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.read],
    instanceAccess: { by: "type" },
    accessNote: { summary: "rows are narrowed by `canViewDashboard`: the caller sees a dashboard when a team grant, the global manage rule, or its visibility (authenticated, one of its roles, public) allows it, and its catalog system (if any) is readable." },
  }).output(z.object({ dashboards: z.array(DashboardSummarySchema) })),

  /**
   * Dashboards of one system. The system must be readable (parent scope); the
   * rows are further narrowed to dashboards the caller can read.
   */
  listDashboardsForSystem: proc({
    ai: {
      label: "List dashboards for system",
      effect: "read",
      description:
        "List the dashboards of one system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.read],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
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
      label: "Get dashboard",
      effect: "read",
      description:
        "Get one dashboard with its panels, their queries and visualization options, and its default time range. Find the dashboard id with {{tool:dashboards.listDashboards}}. Read it before changing it with {{tool:dashboards.propose}}.",
    },
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.read],
    // The global read rule OR a team grant opens the call; visibility (team,
    // signed-in, roles, public) is decided per dashboard in the handler.
    instanceAccess: { by: "type" },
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
      label: "Get public access gaps",
      effect: "read",
      description:
        "Check which data sources of a dashboard would show nothing to guests when it is published publicly, and which capabilities the Anonymous role lacks for them. Pass the data source ids the panels use (from {{tool:dashboards.getBuildingBlocks}}). Run it before setting visibility to public.",
    },
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.manage],
    // An editor helper reached by team-scoped dashboard builders too.
    instanceAccess: { by: "type" },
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
      label: "Get published dashboard",
      effect: "read",
      description:
        "Get a dashboard that is published publicly, as a visitor who is not signed in sees it. Returns null when it is not public.",
    },
    userType: "public",
    // Handler-enforced: a signed-in caller without the rule may still open what
    // the Anonymous role may, which no declarative mode can express.
    access: [],
    accessNote: {
      summary:
        "returns the dashboard only when its visibility is `public`, its catalog system (if any) is readable, and the caller may open public dashboards (`dashboards.published.read`, its own or the Anonymous role's) or may view this dashboard anyway; null otherwise.",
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
    ai: { handTool: dashboardsAiTools.propose },
    operationType: "mutation",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id", parent: { type: catalogResourceTypes.system, idParam: "systemId" } },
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
    ai: { handTool: dashboardsAiTools.propose },
    operationType: "mutation",
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(UpdateDashboardInputSchema)
    .output(DashboardSchema),

  /** Delete a dashboard. */
  deleteDashboard: proc({
    ai: {
      label: "Delete dashboard",
      effect: "destructive",
      description:
        "Delete a dashboard and all of its panels. Find the dashboard id with {{tool:dashboards.listDashboards}}.",
    },
    userType: "authenticated",
    access: [dashboardsAccess.dashboard.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: dashboardsResourceTypes.dashboard, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema.describe("Id of the dashboard.") }))
    .output(z.object({ success: z.boolean() })),

  /**
   * The dashboards pinned to the caller's Home, below the triage list: their
   * own list (even an empty one), else the organization's default pins, else
   * none. Personal state of a signed-in user: no rule is needed, and every
   * returned dashboard is one the caller can open.
   */
  getHomePins: proc({
    docs: {
      summary: "The dashboards pinned to your Home",
      notes: [
        "`source` is `user` when you have your own pin list (an empty list included), `global` when Home shows the organization's default pins, and `none` when there is nothing to show.",
      ],
    },
    ai: {
      label: "Get home pins",
      effect: "read",
      description:
        "List the dashboards pinned to your Home page (start page), in order, and whether they are your own pins or the pins set for everyone. Also returns the organization's default home page dashboards.",
    },
    userType: "user",
    // Personal state: any signed-in user. The handler only returns dashboards
    // the caller can view, so no rule is needed.
    access: [],
    accessNote: {
      summary:
        "returns only pinned dashboards the caller can view (`canViewDashboard` and a readable catalog system); unreadable pins are skipped.",
    },
  }).output(HomePinsSchema),

  /** Replace the caller's own pin list (ordered). */
  setMyHomePins: proc({
    docs: {
      summary: "Pin dashboards to your Home",
      sideEffects: [
        "Replaces your own pin list. From then on your Home shows your list, not the organization's default pins, even when it is empty.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "A dashboard does not exist or you cannot view it." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Set my home pins",
      effect: "mutate",
      description:
        "Pin dashboards to your Home page, below what needs attention. Pass the complete ordered list of dashboard ids (it replaces your pins); to add one, read your pins with {{tool:dashboards.getHomePins}} first and append it. Find dashboard ids with {{tool:dashboards.listDashboards}}.",
      preview: {
        summary: "Pin {input.dashboardIds.length} dashboard(s) to your Home, in the given order.",
      },
    },
    userType: "user",
    // Personal state: only ever touches the caller's own pins. The handler
    // only lets them pin dashboards they can already view.
    access: [],
    accessNote: {
      summary: "only dashboards the caller can view (`canViewDashboard`) can be pinned.",
    },
  })
    .input(SetHomePinsInputSchema)
    .output(z.object({ success: z.boolean() })),

  /** Drop the caller's own pin list: their Home follows the organization default again. */
  resetMyHomePins: proc({
    docs: {
      summary: "Reset your Home to the default pins",
      sideEffects: ["Deletes your own pin list."],
      idempotent: true,
    },
    ai: {
      label: "Reset my home pins",
      effect: "mutate",
      description:
        "Reset your Home page to the dashboards pinned for everyone: drops your own pinned dashboards.",
      preview: {
        summary: "Drop your own Home pins and show the pins set for everyone.",
      },
    },
    userType: "user",
    // Personal state: only ever touches the caller's own pins.
    access: [],
  }).output(z.object({ success: z.boolean() })),

  /**
   * Replace the organization's default pins: what users without their own pin
   * list see on Home. An admin setting (its own rule): deliberately
   * global-only, not team-scoped.
   */
  setGlobalHomePins: proc({
    docs: {
      summary: "Pin dashboards to Home for everyone",
      sideEffects: [
        "Replaces the default pins shown to every user who has not pinned their own dashboards.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "A dashboard does not exist or you cannot view it." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Set global home pins",
      effect: "mutate",
      description:
        "Pin dashboards to the Home page for everyone: the default home page dashboards of users who have not pinned their own. Pass the complete ordered list (it replaces the default pins; an empty list removes them). Read the current ones with {{tool:dashboards.getHomePins}} and find dashboard ids with {{tool:dashboards.listDashboards}}.",
      preview: {
        summary: "Pin {input.dashboardIds.length} dashboard(s) to Home for everyone who has not pinned their own.",
      },
    },
    userType: "authenticated",
    access: [dashboardsAccess.home],
    instanceAccess: { by: "global" },
    accessNote: {
      summary: "only dashboards the caller can view (`canViewDashboard`) can be pinned.",
    },
  })
    .input(SetHomePinsInputSchema)
    .output(z.object({ success: z.boolean() })),
};

export const DashboardsApi = createClientDefinition({ plugin: pluginMetadata, contract: dashboardsContract });
