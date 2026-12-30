import { catalogResourceTypes } from "@checkstack/catalog-common";
import { z } from "zod";
import {
  createClientDefinition,
  PaginatedResult,
  PaginationInput,
  proc,
  ResourceIdSchema,
} from "@checkstack/common";
import { maintenanceAccess, maintenanceResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  MaintenanceWithSystemsSchema,
  MaintenanceDetailSchema,
  MaintenanceUpdateSchema,
  MaintenanceLinkSchema,
  AddMaintenanceLinkInputSchema,
  CreateMaintenanceInputSchema,
  UpdateMaintenanceInputSchema,
  AddMaintenanceUpdateInputSchema,
  EditMaintenanceUpdateInputSchema,
  DeleteMaintenanceUpdateInputSchema,
  UpdateMaintenanceLinkInputSchema,
  MaintenanceStatusEnum,
  BulkMaintenanceActionResultSchema,
  BulkMaintenanceIdsInputSchema,
  BulkCloseMaintenancesInputSchema,
} from "./schemas";

/**
 * Input of `listMaintenances`: the platform `{ limit, offset }` pagination
 * (limit 1-100, default 20) plus the maintenance filters. Results are latest
 * start first; `total` in the output counts every maintenance the caller may
 * read that matches the filters.
 */
export const ListMaintenancesInputSchema = PaginationInput.extend({
  ids: z
    .array(ResourceIdSchema)
    .max(200)
    .optional()
    .describe("Only these maintenances."),
  status: MaintenanceStatusEnum.optional().describe(
    "Only maintenances in this status.",
  ),
  systemId: ResourceIdSchema.optional().describe(
    "Only maintenances affecting this system.",
  ),
  includeCompleted: z
    .boolean()
    .optional()
    .default(false)
    .describe("Include completed maintenances (hidden by default)."),
  /** Case-insensitive substring match on the maintenance title. */
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe("Case-insensitive title search."),
});
/** The filters of the list (everything except the page window). */
export type ListMaintenancesFilters = Omit<
  z.input<typeof ListMaintenancesInputSchema>,
  "limit" | "offset"
>;

export const maintenanceContract = {
  /** List all maintenances with optional status filter */
  listMaintenances: proc({
    ai: {
      label: "List maintenances",
      effect: "read",
      callAssistant: true,
      id: "maintenance.list",
      description:
        "List planned maintenance windows, optionally filtered by status, system or a title search (query), latest start first, one page at a time (limit up to 100, default 20; offset to page on; total is the full match count). Use this to see what is scheduled or in progress or to find a maintenance id.",
      core: true,
    },
    userType: "public",
    access: [maintenanceAccess.maintenance.read],
    // The shared `maintenance` rule declares `idParam: "systemId"`, but grants
    // are keyed per-MAINTENANCE id (see frontend TeamAccessEditor
    // resourceType="maintenance.maintenance" resourceId={maintenance.id}). This
    // list returns the paginated `{ items: [...] }`; each item has a string `.id` that
    // equals the grant resourceId, so post-filter by `items`.
    instanceAccess: { by: "listFilter" },
    accessNote: {
      summary:
        "ADDITIONALLY an maintenance attached only to systems the caller cannot read (team-private) is omitted; an maintenance touching at least one readable system stays visible. Maintenances with no system follow their own grants.",
    },
  })
    .input(ListMaintenancesInputSchema.optional())
    .output(PaginatedResult(MaintenanceWithSystemsSchema)),

  /** Get a single maintenance with all details */
  /**
   * Of the given maintenance ids, which may the caller READ?
   *
   * Backs viewability-aware mention rendering: a `#` reference becomes a link
   * only when the reader may actually open it, and renders as plain text
   * otherwise. See `resolveIncidentRefs` in `@checkstack/incident-common` for
   * the full rationale - the two are deliberately identical in shape.
   *
   * Returns only ids, and only for readable maintenances, so an unreadable or
   * deleted one is indistinguishable from one that never existed.
   */
  resolveMaintenanceRefs: proc({
    docs: {
      summary: "Check which maintenance ids in a set the caller can read (for mention rendering)",
      description: "Public so mentions render as links only when the viewer can open the maintenance. Applies the same per-id read filter as the list.",
    },
    ai: {
      exclude:
        "UI plumbing for viewability-aware mention rendering; it only echoes back which of the given ids are readable, and maintenance.list already returns readable maintenances with their titles.",
    },
    operationType: "query",
    userType: "public",
    access: [maintenanceAccess.maintenance.read],
    // Same per-id read post-filter as `listMaintenances`, so this can never be
    // more permissive than the list.
    instanceAccess: { by: "listFilter" },
    accessNote: {
      summary:
        "ADDITIONALLY an maintenance attached only to systems the caller cannot read (team-private) is omitted; an maintenance touching at least one readable system stays visible. Maintenances with no system follow their own grants.",
    },
  })
    .input(z.object({ ids: z.array(ResourceIdSchema).max(200) }))
    .output(z.object({ maintenances: z.array(z.object({ id: z.string() })) })),

  getMaintenance: proc({
    ai: {
      label: "Get maintenance",
      effect: "read",
      callAssistant: true,
      id: "maintenance.get",
      description:
        "Get one maintenance window with its updates and links. Find the maintenance id with {{tool:maintenance.list}}.",
    },
    userType: "public",
    access: [maintenanceAccess.maintenance.read],
    // OBJECT-scoped: grants are keyed per-MAINTENANCE id, so pre-check the
    // maintenance's own id. Without this override the shared rule's
    // `idParam: "systemId"` finds nothing on `{ id }` and skips the check (G9).
    instanceAccess: { by: "id", idParam: "id" },
    accessNote: {
      summary:
        "the base read is gated above; ADDITIONALLY the response is audience-" +
        "graded in the handler: internal-audience updates, edit history and " +
        "the authors of other people's updates are shown only to a caller who holds the View internal maintenance updates " +
        "rule, can MANAGE the maintenance, or is a trusted service; everyone else sees " +
        "the public-audience subset. A maintenance attached only to systems the " +
        "caller cannot read (team-private) returns null, like an unknown id.",
    },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(MaintenanceDetailSchema.nullable()),

  /** Get active or upcoming maintenances for a specific system */
  // SYSTEM-scoped: input has `systemId`; output is a bare array so `listFilter` is
  // not applicable, but `parent` with `idParam` gates on the owning system
  // grant directly — no wrapper key required.
  getMaintenancesForSystem: proc({
    ai: {
      label: "Get maintenances for system",
      effect: "read",
      callAssistant: true,
      description:
        "List the maintenance windows that affect one system. Get the system id from {{tool:catalog.listSystems}}; use {{tool:maintenance.get}} for a window's full timeline.",
    },
    userType: "public",
    access: [maintenanceAccess.maintenance.read],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
    accessNote: {
      summary:
        "Team-private maintenances attached to the system are omitted unless the caller can read them (same verdict as the per-id read).",
    },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(z.array(MaintenanceWithSystemsSchema)),

  /** Get active maintenances for multiple systems in a single request.
   * Used for efficient dashboard rendering to avoid N+1 queries.
   */
  // SYSTEM-scoped bulk: output `maintenances` is `Record<systemId, Maintenance[]>`,
  // so `parent` with `record` gates on catalog.system access for each key.
  getBulkMaintenancesForSystems: proc({
    ai: {
      label: "Get bulk maintenances for systems",
      effect: "read",
      callAssistant: true,
      description:
        "Get the active or upcoming maintenance windows for several systems in one call, keyed by system id. Get the system ids from {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [maintenanceAccess.maintenance.read],
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "maintenances" },
    accessNote: {
      summary:
        "Team-private maintenances attached to a readable system are omitted unless the caller can read them (same verdict as the per-id read).",
    },
  })
    .route({ method: "POST" })
    .input(z.object({ systemIds: z.array(ResourceIdSchema).max(1000) }))
    .output(
      z.object({
        maintenances: z.record(
          z.string(),
          z.array(MaintenanceWithSystemsSchema),
        ),
      }),
    ),

  /**
   * Bulk fetch of each maintenance's update timeline, keyed by maintenance id.
   * Backs the public status page's maintenance widget so rendering the update
   * timeline for N windows costs ONE request instead of an N+1 fan-out of
   * {@link getMaintenance} (which the widget was calling purely for `.updates`).
   * The handler applies the SAME per-maintenance audience filter as
   * `getMaintenance` (Item 3/5), so logged-in/internal updates and author
   * identity never reach a caller who is not a manager of that maintenance; the
   * public widget re-filters to `public` on top.
   *
   * `record: "updates"` mirrors `getMaintenance`'s own-object read gate
   * (`idParam: "id"`) as a record post-filter: each maintenance-id key is
   * checked against the caller's `maintenance.maintenance` read grant, exactly
   * like `listMaintenances`' `listFilter`. Maintenances with no updates are omitted.
   */
  getBulkMaintenanceUpdates: proc({
    ai: {
      label: "Get bulk maintenance updates",
      effect: "read",
      callAssistant: true,
      description:
        "Get the update timelines of several maintenances in one call, keyed by maintenance id. Find the ids with {{tool:maintenance.list}}; internal updates appear only to callers allowed to see internal maintenance updates.",
    },
    userType: "public",
    access: [maintenanceAccess.maintenance.read],
    instanceAccess: { by: "record", key: "updates" },
    accessNote: {
      summary:
        "per-record read is gated above; ADDITIONALLY each maintenance's updates " +
        "are audience-graded in the handler - internal-audience updates and " +
        "the authors of other people's updates appear " +
        "only to a caller who holds the View internal maintenance updates rule or " +
        "can MANAGE that maintenance.",
    },
  })
    .route({ method: "POST" })
    .input(z.object({ maintenanceIds: z.array(ResourceIdSchema).max(200) }))
    .output(
      z.object({
        updates: z.record(z.string(), z.array(MaintenanceUpdateSchema)),
      }),
    ),

  /**
   * Get maintenance windows that OVERLAP a time range `[from, to]` for the
   * given systems, INCLUDING already-completed windows and EXCLUDING only
   * `cancelled` ones. Unlike `getBulkMaintenancesForSystems` (active/scheduled
   * only), this backs TRAILING-window budget math (the SLO error-budget
   * maintenance exclusion): a planned maintenance that has since completed must
   * still be subtracted, and the subtracted amount must not jump when the
   * window transitions `scheduled -> in_progress -> completed`. Overlap test is
   * `startAt <= to AND endAt >= from`. Output is `Record<systemId, windows[]>`,
   * so `parent` with `record` gates on catalog.system access per key
   * (a trusted service-to-service loopback caller passes the gate).
   */
  getMaintenanceWindowsForRange: proc({
    ai: {
      label: "Get maintenance windows for range",
      effect: "read",
      callAssistant: true,
      description:
        "List the maintenance windows overlapping a time range for several systems, keyed by system id. The end of a window that was closed early is when it was closed. Useful to check what was or will be under maintenance when investigating an outage. Get the system ids from {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [maintenanceAccess.maintenance.read],
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "maintenances" },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemIds: z.array(ResourceIdSchema).max(1000),
        from: z.date(),
        to: z.date(),
      }),
    )
    .output(
      z.object({
        maintenances: z.record(
          z.string(),
          z.array(MaintenanceWithSystemsSchema),
        ),
      }),
    ),

  /** Create a new maintenance */
  createMaintenance: proc({
    docs: {
      summary: "Schedule a maintenance window on one or more systems",
      sideEffects: [
        "Creates the maintenance and writes an owning-team grant for the creator's team.",
        "Fires the maintenance created trigger for automations.",
        "Invalidates the maintenance caches and broadcasts a realtime refresh signal.",
        "Notifies everyone who follows the maintenance, an affected system, one of their groups or all maintenance, with the title, description and window.",
      ],
      notes: [
        "You need manage on each referenced system, or a create-capability grant on maintenances.",
        "Can suppress health notifications for its systems while it is active.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create maintenance",
      effect: "mutate",
      id: "maintenance.create",
      description: "Schedule a new maintenance window over one or more systems with a start and end time. Provide startAt/endAt as ISO 8601 timestamps; endAt must be after startAt. Find system ids with the catalog read tools first.",
      preview: {
        summary: "Create maintenance \"{input.title}\" from {input.startAt} to {input.endAt} affecting {input.systemIds.length} system(s){input.suppressNotifications? (notifications suppressed)}.",
      },
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.manage],
    // CREATE-MODE team ownership: middleware pre-checks create-capability and
    // post-write sets the owning-team grant keyed as
    // `maintenance.maintenance / <created id>` (the idField "id" on the
    // MaintenanceWithSystemsSchema response). The `teamId` input field is
    // optional so existing callers that omit it continue to work globally.
    // Anyone who can MANAGE a referenced system may create one for it; the
    // result stays globally readable. Falls back to a per-type
    // create-capability grant when no parent gate matches.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id", parent: { type: catalogResourceTypes.system, idParam: "systemIds" } },
  })
    .input(CreateMaintenanceInputSchema)
    .output(MaintenanceWithSystemsSchema),

  /** Update an existing maintenance */
  updateMaintenance: proc({
    docs: {
      summary: "Change a maintenance window's title, schedule, systems or settings",
      sideEffects: [
        "Fires the maintenance updated trigger when state changed.",
        "Invalidates the maintenance caches and broadcasts a realtime refresh signal.",
        "New times can put the window back to scheduled: a running one that now starts later, or a completed one that now ends in the future.",
      ],
      notes: [
        "Subscribers are not notified of an edit; post an update with `addUpdate` to tell them.",
        "Systems newly added via `systemIds` need manage on each added system unless you hold the global manage rule.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No maintenance has this id." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update maintenance",
      effect: "mutate",
      id: "maintenance.update",
      description: "Update an existing maintenance window by id with a partial body (only provided fields change). Provide startAt/endAt as ISO 8601 timestamps if changing them. Find the id with the maintenance read tools first.",
      preview: {
        summary: "Update maintenance \"{current.title}\".",
        current: {
          procedure: "getMaintenance",
          args: {
            id: "id",
          },
          notFound: "No maintenance found with that id. List maintenances first to get a valid id.",
        },
        diff: {
          title: "title",
          description: "description",
          suppressNotifications: "suppressNotifications",
          startAt: "startAt",
          endAt: "endAt",
          systemIds: "systemIds",
        },
      },
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.manage],
    // OBJECT-scoped: pre-check the maintenance's own grant (G9 fix).
    instanceAccess: { by: "id", idParam: "id" },
    accessNote: {
      summary:
        "systems newly added via `systemIds` require MANAGE on each added catalog system (the create.parent rule), unless the caller holds the global manage rule; already-attached systems need no extra check.",
    },
  })
    .route({ method: "PATCH" })
    .input(UpdateMaintenanceInputSchema)
    .output(MaintenanceWithSystemsSchema),

  /** Add a status update to a maintenance */
  addUpdate: proc({
    docs: {
      summary: "Post a status update on a maintenance, optionally changing its status",
      sideEffects: [
        "Appends the update and, with `statusChange`, moves the maintenance to that status.",
        "Fires the maintenance updated trigger.",
        "Invalidates the maintenance caches and broadcasts a realtime refresh signal.",
        "Notifies followers: \"started\" when it moves to in progress, \"completed\" when it completes, otherwise \"updated\".",
      ],
      notes: [
        "An update with visibility `internal` never reaches followers.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Add maintenance update",
      effect: "mutate",
      description: "Post a status update (a message, optionally changing the maintenance status) to an existing maintenance window. Find the maintenance id with the maintenance read tools first.",
      preview: {
        summary: "Post an update to maintenance \"{input.maintenanceId}\"[ (status -> {input.statusChange})]: \"{input.message}\".",
      },
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.operate],
    // OBJECT-scoped: input carries the maintenance id as `maintenanceId`.
    instanceAccess: { by: "id", idParam: "maintenanceId" },
  })
    .input(AddMaintenanceUpdateInputSchema)
    .output(MaintenanceUpdateSchema),

  /**
   * Edit a published update in place. Object-scoped on the OWNING maintenance
   * via `maintenanceId` (mirrors addUpdate). The handler scopes the write by
   * `maintenanceId`, and a `statusChange` edit on the LATEST update re-derives
   * the maintenance status. Sets `editedAt`.
   */
  editUpdate: proc({
    docs: {
      summary: "Edit a posted maintenance update in place",
      sideEffects: [
        "Rewrites the update.",
        "Invalidates the maintenance caches and broadcasts a realtime refresh signal.",
      ],
      notes: [
        "Subscribers are not notified again.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The maintenance or update does not exist." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Edit maintenance update",
      effect: "mutate",
      names: {
        id: { read: { procedure: "getMaintenance", args: { id: "maintenanceId" }, items: "updates", label: "{current.message}" } },
      },
      description:
        "Edit the message or visibility of an existing maintenance update in place. Find the maintenance id with {{tool:maintenance.list}} and the update id with {{tool:maintenance.get}}.",
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.operate],
    instanceAccess: { by: "id", idParam: "maintenanceId" },
    accessNote: {
      summary:
        "ADDITIONALLY the handler lets a caller who can only RESPOND (operate " +
        "without manage on the maintenance) edit just the updates they posted " +
        "themselves; editing someone else's update needs MANAGE (global or a " +
        "manager of the maintenance).",
    },
  })
    .route({ method: "PATCH" })
    .input(EditMaintenanceUpdateInputSchema)
    .output(MaintenanceUpdateSchema),

  /**
   * Delete a published update. Object-scoped on the OWNING maintenance via
   * `maintenanceId` (mirrors removeLink); the handler scopes the delete by
   * `maintenanceId`.
   */
  deleteUpdate: proc({
    docs: {
      summary: "Delete an update from a maintenance timeline",
      sideEffects: [
        "Removes the update.",
        "Invalidates the maintenance caches and broadcasts a realtime refresh signal.",
      ],
      notes: [
        "Subscribers are not notified.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete maintenance update",
      effect: "destructive",
      names: {
        id: { read: { procedure: "getMaintenance", args: { id: "maintenanceId" }, items: "updates", label: "{current.message}" } },
      },
      description: "Delete a published status update from a maintenance window by update id and its owning maintenanceId. Destructive and cannot be undone. Find the update id and maintenanceId with the maintenance read tools first.",
      preview: {
        summary: "Delete update \"{input.id}\" from maintenance {input.maintenanceId}. This is permanent.",
      },
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.manage],
    instanceAccess: { by: "id", idParam: "maintenanceId" },
  })
    .route({ method: "DELETE" })
    .input(DeleteMaintenanceUpdateInputSchema)
    .output(z.object({ success: z.boolean() })),

  /** Close a maintenance early (sets status to completed) */
  closeMaintenance: proc({
    docs: {
      summary: "Close a maintenance early, optionally with a closing message",
      sideEffects: [
        "Sets the status to completed; the reactive maintenance entity change fires for automations.",
        "Invalidates the maintenance caches and broadcasts a realtime refresh signal.",
        "Notifies followers of the maintenance and its affected systems that the maintenance is completed, including the message.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No maintenance has this id." },
      ],
    },
    ai: {
      label: "Close maintenance",
      effect: "mutate",
      id: "maintenance.close",
      description: "Close a maintenance window early by id, setting its status to completed, with an optional closing message. Find the id with the maintenance read tools first.",
      preview: {
        summary: "Close maintenance \"{current.title}\" early (status -> completed)[: \"{input.message}\"].",
        current: {
          procedure: "getMaintenance",
          args: {
            id: "id",
          },
          notFound: "No maintenance found with that id. List maintenances first to get a valid id.",
        },
      },
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.operate],
    // OBJECT-scoped: pre-check the maintenance's own grant (G9 fix).
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema, message: z.string().max(10_000).optional() }))
    .output(MaintenanceWithSystemsSchema),

  /** Add a link (e.g. change ticket, runbook) to a maintenance */
  addLink: proc({
    docs: {
      summary: "Attach a link (change ticket, runbook) to a maintenance",
      sideEffects: [
        "Stores the link and invalidates the maintenance caches.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Add maintenance link",
      effect: "mutate",
      description: "Attach a link (e.g. a change ticket or runbook URL, with an optional label) to an existing maintenance window. Find the maintenance id with the maintenance read tools first.",
      preview: {
        summary: "Add link[ \"{input.label}\"] ({input.url}) to maintenance \"{input.maintenanceId}\".",
      },
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.operate],
    // OBJECT-scoped: input carries the maintenance id as `maintenanceId`.
    instanceAccess: { by: "id", idParam: "maintenanceId" },
  })
    .input(AddMaintenanceLinkInputSchema)
    .output(MaintenanceLinkSchema),

  /**
   * Edit a link in place. Object-scoped on the OWNING maintenance via
   * `maintenanceId` (mirrors removeLink), so a team-scoped maintenance manager
   * may edit links on their own maintenance without the global rule. The handler
   * additionally scopes the update by `maintenanceId`, so a link id cannot be
   * paired with a foreign maintenance the caller happens to manage.
   */
  updateLink: proc({
    docs: {
      summary: "Edit a maintenance link's label or URL",
      sideEffects: [
        "Updates the link and invalidates the maintenance caches.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Update maintenance link",
      effect: "mutate",
      names: {
        id: { read: { procedure: "getMaintenance", args: { id: "maintenanceId" }, items: "links", label: "[{current.label} ]{current.url}" } },
      },
      description:
        "Change the label or URL of a link on a maintenance. Find the maintenance id with {{tool:maintenance.list}} and the link id with {{tool:maintenance.get}}.",
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.operate],
    instanceAccess: { by: "id", idParam: "maintenanceId" },
  })
    .route({ method: "PATCH" })
    .input(UpdateMaintenanceLinkInputSchema)
    .output(MaintenanceLinkSchema),

  /** Remove a link from a maintenance */
  removeLink: proc({
    docs: {
      summary: "Remove a link from a maintenance",
      sideEffects: [
        "Deletes the link and invalidates the maintenance caches.",
      ],
      notes: [
        "Scoped to the maintenance: a link id of another maintenance matches nothing.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove maintenance link",
      effect: "destructive",
      names: {
        id: { read: { procedure: "getMaintenance", args: { id: "maintenanceId" }, items: "links", label: "[{current.label} ]{current.url}" } },
      },
      description: "Remove a link from a maintenance window by link id and its owning maintenanceId. Destructive and cannot be undone. Find the link id and maintenanceId with the maintenance read tools first.",
      preview: {
        summary: "Remove link \"{input.id}\" from maintenance {input.maintenanceId}. This is permanent.",
      },
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.operate],
    // Object-scoped on the OWNING maintenance via `maintenanceId` (mirrors
    // addLink), so a team-scoped maintenance manager may remove links on their
    // own maintenance without the global rule. The handler additionally scopes
    // the delete by `maintenanceId`, so a link id cannot be paired with a foreign
    // maintenance the caller happens to manage.
    instanceAccess: { by: "id", idParam: "maintenanceId" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema, maintenanceId: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  /** Delete a maintenance */
  deleteMaintenance: proc({
    docs: {
      summary: "Permanently delete a maintenance",
      sideEffects: [
        "Deletes the maintenance with its updates and links, and removes its team grants.",
        "Invalidates the maintenance caches and broadcasts a realtime refresh signal.",
      ],
      notes: [
        "Returns `success: false` when it does not exist.",
        "Subscribers are not notified; close it instead to tell them it is over.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete maintenance",
      effect: "destructive",
      id: "maintenance.delete",
      description: "Delete a maintenance window by id. Destructive and cannot be undone: it also removes the maintenance's updates and links. Find the id with the maintenance read tools first.",
      preview: {
        summary: "Delete maintenance \"{current.title}\". This is permanent and also removes its updates and links.",
        current: {
          procedure: "getMaintenance",
          args: {
            id: "id",
          },
          notFound: "No maintenance found with that id. List maintenances first to get a valid id.",
        },
      },
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.manage],
    // OBJECT-scoped: `id` is the maintenance's own id (G9 fix).
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: maintenanceResourceTypes.maintenance, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  /**
   * Mass-delete maintenances, authorizing EACH id against the caller's manage
   * grant via the `bulk` instance-access mode. `input.ids` is
   * pre-partitioned into the caller's manageable subset and the denied
   * remainder BEFORE the handler runs, so an unauthorized id is never deleted.
   * Returns a per-id result for partial-success reporting.
   */
  bulkDeleteMaintenances: proc({
    docs: {
      summary: "Delete several maintenances at once",
      sideEffects: [
        "Each deleted maintenance has the same effects as `deleteMaintenance`.",
      ],
      notes: [
        "Only maintenances you can manage are deleted; others are reported per id as forbidden.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Bulk delete maintenances",
      effect: "destructive",
      description:
        "Permanently delete several maintenances at once, including their updates and links. Returns a per-id result; ids the caller cannot manage are reported as forbidden. Find the ids with {{tool:maintenance.list}}.",
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.manage],
    instanceAccess: { by: "bulk", idsParam: "ids" },
    deletes: { resourceType: maintenanceResourceTypes.maintenance, resultsKey: "results" },
  })
    .route({ method: "POST" })
    .input(BulkMaintenanceIdsInputSchema)
    .output(z.object({ results: z.array(BulkMaintenanceActionResultSchema) })),

  /**
   * Mass-close maintenances (the "resolve"-equivalent: status → completed,
   * mirroring the single-item `closeMaintenance`). Authorizes EACH id against
   * the caller's manage grant via the `bulk` mode; only authorized ids
   * are closed and a per-id result is returned. Already-completed/cancelled or
   * missing ids are reported, never fatal.
   */
  bulkCloseMaintenances: proc({
    docs: {
      summary: "Close several maintenances at once with an optional shared message",
      sideEffects: [
        "Each closed maintenance has the same effects as `closeMaintenance`, including follower notifications.",
      ],
      notes: [
        "Only maintenances you can manage are closed; others are reported per id as forbidden.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Bulk close maintenances",
      effect: "mutate",
      description:
        "Close several maintenances at once, optionally with a shared message. Returns a per-id result; already-closed or forbidden ids are reported, not fatal. Find the ids with {{tool:maintenance.list}}.",
    },
    userType: "authenticated",
    access: [maintenanceAccess.maintenance.operate],
    instanceAccess: { by: "bulk", idsParam: "ids" },
  })
    .route({ method: "POST" })
    .input(BulkCloseMaintenancesInputSchema)
    .output(z.object({ results: z.array(BulkMaintenanceActionResultSchema) })),

  /** Check if a system has active maintenance with notification suppression enabled.
   * Used by healthcheck to skip notifications during expected downtime.
   * Service-to-service endpoint (not exposed to users).
   */
  hasActiveMaintenanceWithSuppression: proc({
    docs: {
      summary: "Check whether a system is in a maintenance that suppresses notifications (service only)",
      description: "Backend-to-backend read used to mute health notifications during a suppressing maintenance window.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(z.object({ suppressed: z.boolean() })),

  /** Check if a system currently has an active maintenance window,
   * regardless of notification-suppression. Used by automations and the
   * health-state provider to gate on maintenance state without coupling
   * to the suppression flag. Service-to-service endpoint.
   */
  hasActiveMaintenance: proc({
    docs: {
      summary: "Check whether a system is in an active maintenance window (service only)",
      description: "Backend-to-backend read for automations and the health-state provider; ignores the suppression flag.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(z.object({ active: z.boolean() })),
};

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(MaintenanceApi);
export const MaintenanceApi = createClientDefinition({ plugin: pluginMetadata, contract: maintenanceContract });
