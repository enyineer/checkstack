import { catalogResourceTypes } from "@checkstack/catalog-common";
import { z } from "zod";
import {
  createClientDefinition,
  PaginatedResult,
  PaginationInput,
  proc,
  ResourceIdSchema,
} from "@checkstack/common";
import { incidentAccess, incidentResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  IncidentWithSystemsSchema,
  IncidentDetailSchema,
  IncidentUpdateSchema,
  IncidentLinkSchema,
  AddIncidentLinkInputSchema,
  CreateIncidentInputSchema,
  UpdateIncidentInputSchema,
  AddIncidentUpdateInputSchema,
  EditIncidentUpdateInputSchema,
  DeleteIncidentUpdateInputSchema,
  UpdateIncidentLinkInputSchema,
  IncidentStatusEnum,
  IncidentHealthOverrideEnum,
  BulkIncidentActionResultSchema,
  BulkIncidentIdsInputSchema,
  BulkResolveIncidentsInputSchema,
  LinkIncidentProblemsInputSchema,
  UnlinkIncidentProblemInputSchema,
} from "./schemas";

/**
 * One active incident forcing a health status onto a system. Returned by
 * `getActiveHealthOverrides` and consumed by `@checkstack/healthcheck-backend`
 * to fold incident overrides into a system's derived health (worst-wins).
 */
export const SystemHealthOverrideSchema = z.object({
  status: IncidentHealthOverrideEnum,
  incidentId: z.string(),
  incidentTitle: z.string(),
});
export type SystemHealthOverride = z.infer<typeof SystemHealthOverrideSchema>;

/**
 * Input of `listIncidents`: the platform `{ limit, offset }` pagination
 * (limit 1-100, default 20) plus the incident filters. Results are newest
 * first; `total` in the output counts every incident the caller may read that
 * matches the filters.
 */
export const ListIncidentsInputSchema = PaginationInput.extend({
  ids: z
    .array(ResourceIdSchema)
    .max(200)
    .optional()
    .describe("Only these incidents."),
  status: IncidentStatusEnum.optional().describe("Only incidents in this status."),
  systemId: ResourceIdSchema.optional().describe(
    "Only incidents affecting this system.",
  ),
  includeResolved: z
    .boolean()
    .optional()
    .default(false)
    .describe("Include resolved incidents (hidden by default)."),
  /** Case-insensitive substring match on the incident title. */
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe("Case-insensitive title search; also matches an INC-<n> reference."),
});
/** The filters of the list (everything except the page window). */
export type ListIncidentsFilters = Omit<
  z.input<typeof ListIncidentsInputSchema>,
  "limit" | "offset"
>;

export const incidentContract = {
  /** List all incidents with optional filters */
  listIncidents: proc({
    ai: {
      label: "List incidents",
      effect: "read",
      callAssistant: true,
      id: "incident.list",
      description:
        "List incidents, optionally filtered by status, system or a title search (query), newest first, one page at a time (limit up to 100, default 20; offset to page on; total is the full match count). Use this to see what is currently open or to find an incident id.",
      core: true,
    },
    userType: "public",
    access: [incidentAccess.incident.read],
    // Grants are keyed by INCIDENT id (frontend `TeamAccessEditor` writes
    // `resourceType="incident.incident"`, `resourceId={incident.id}`). Each
    // returned item is an `IncidentWithSystems` whose `.id` is the incident id,
    // so the list post-filter matches grants correctly.
    instanceAccess: { by: "listFilter" },
    accessNote: {
      summary:
        "ADDITIONALLY an incident attached only to systems the caller cannot read (team-private) is omitted; an incident touching at least one readable system stays visible. Incidents with no system follow their own grants.",
    },
  })
    .input(ListIncidentsInputSchema.optional())
    .output(PaginatedResult(IncidentWithSystemsSchema)),

  /**
   * Of the given incident ids, which may the caller READ?
   *
   * Backs viewability-aware mention rendering: a `#` reference to an incident
   * becomes a link only when the reader may actually open it, and renders as
   * plain text otherwise.
   *
   * Deliberately a DEDICATED procedure rather than a filter over
   * {@link listIncidents}: that list is shaped for browsing (it hides resolved
   * incidents unless asked, and any future pagination would hide more), so a
   * reference missing from it is not evidence the caller cannot read it.
   * Answering from the ids themselves keeps "may I see this?" separate from
   * "what would I like to browse?".
   *
   * Returns only the id, and only for readable incidents. Nothing about an
   * unreadable or deleted incident is disclosed - not its title, not its
   * existence - so an absent id is indistinguishable from one that never
   * existed. That is why the response carries no titles: the label already
   * lives in the authored markdown.
   *
   * `listFilter: "incidents"` applies the same per-id read post-filter as
   * `listIncidents`, so this can never be more permissive than the list.
   */
  resolveIncidentRefs: proc({
    docs: {
      summary: "Check which incident ids in a set the caller can read (for mention rendering)",
      description: "Public so mentions render as links only when the viewer can open the incident. Echoes back the readable ids; `incident.list` already returns readable incidents with titles.",
    },
    ai: {
      exclude:
        "UI plumbing for viewability-aware mention rendering; it only echoes back which of the given ids are readable, and incident.list already returns readable incidents with their titles.",
    },
    operationType: "query",
    userType: "public",
    access: [incidentAccess.incident.read],
    instanceAccess: { by: "listFilter" },
    accessNote: {
      summary:
        "ADDITIONALLY an incident attached only to systems the caller cannot read (team-private) is omitted; an incident touching at least one readable system stays visible. Incidents with no system follow their own grants.",
    },
  })
    .input(z.object({ ids: z.array(ResourceIdSchema).max(200) }))
    .output(z.object({ incidents: z.array(z.object({ id: z.string() })) })),

  /** Get a single incident with all details */
  getIncident: proc({
    ai: {
      label: "Get incident",
      effect: "read",
      callAssistant: true,
      id: "incident.get",
      description:
        "Get one incident with its full timeline of updates and its links. Pass the incident id or its reference such as INC-208; find either with {{tool:incident.list}}, whose query also matches references.",
    },
    userType: "public",
    access: [incidentAccess.incident.read],
    // Object-scoped: gate on the incident's OWN grant. The shared `incident`
    // access rule declares `idParam: "systemId"`, but grants are keyed by
    // incident id and this input carries `id` (no `systemId`), so without this
    // override the middleware would find no id and SKIP the check (G9 bug).
    instanceAccess: { by: "id", idParam: "id" },
    accessNote: {
      summary:
        "the base read is gated above; ADDITIONALLY the response is audience-" +
        "graded in the handler: internal-audience updates and links, edit history " +
        "and the authors of other people's updates are shown only to a caller who holds the View internal incident updates " +
        "rule, can MANAGE the incident (global manage or a manager of it), or is a " +
        "trusted service; everyone else sees the public-audience subset. " +
        "When `id` is an INC-<n> reference, the handler resolves it and re-checks " +
        "read access on the resolved incident (team-private incidents stay " +
        "hidden; an unknown or unreadable reference returns null). A caller " +
        "whose only access is a team grant must pass the incident id. " +
        "An incident attached only to systems the caller cannot read " +
        "(team-private) returns null, like an unknown id.",
    },
  })
    .input(
      z.object({
        id: ResourceIdSchema
          .describe("The incident id, or its reference such as INC-208."),
      }),
    )
    .output(IncidentDetailSchema.nullable()),

  /** Get active incidents for a specific system */
  getIncidentsForSystem: proc({
    ai: {
      label: "Get incidents for system",
      effect: "read",
      callAssistant: true,
      description:
        "List the active incidents affecting one system. Get the system id from {{tool:catalog.listSystems}}; use {{tool:incident.get}} for an incident's full timeline.",
    },
    userType: "public",
    access: [incidentAccess.incident.read],
    // SYSTEM-scoped read: input carries `systemId` and this endpoint returns
    // incidents FOR that system. Access follows "can you read that system"
    // (catalog.system / read), not incident-level grants.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
    accessNote: {
      summary:
        "Team-private incidents attached to the system are omitted unless the caller can read them (same verdict as the per-id read).",
    },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(z.array(IncidentWithSystemsSchema)),

  /** Get active incidents for multiple systems in a single request.
   * Used for efficient dashboard rendering to avoid N+1 queries.
   */
  getBulkIncidentsForSystems: proc({
    ai: {
      label: "Get bulk incidents for systems",
      effect: "read",
      callAssistant: true,
      description:
        "Get the active incidents for several systems in one call, keyed by system id. Get the system ids from {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [incidentAccess.incident.read],
    // SYSTEM-scoped bulk read: output is `{ incidents: Record<systemId, ...> }`.
    // The record is keyed by system id, so access follows per-system catalog
    // visibility — the validator post-filters the record to only the system ids
    // the caller can read.
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "incidents" },
    accessNote: {
      summary:
        "Team-private incidents attached to a readable system are omitted unless the caller can read them (same verdict as the per-id read).",
    },
  })
    .route({ method: "POST" })
    .input(z.object({ systemIds: z.array(ResourceIdSchema).max(1000) }))
    .output(
      z.object({
        incidents: z.record(z.string(), z.array(IncidentWithSystemsSchema)),
      }),
    ),

  /**
   * Bulk fetch of each incident's update timeline, keyed by incident id. Backs
   * the public status page's incidents widget so rendering the update timeline
   * for N incidents costs ONE request instead of an N+1 fan-out of
   * {@link getIncident} (which the widget was calling purely for `.updates`).
   * The handler applies the SAME per-incident audience filter as `getIncident`
   * (Item 3/5), so logged-in/internal updates and author identity never reach a
   * caller who is not a manager of that incident; the public widget re-filters
   * to `public` on top.
   *
   * `record: "updates"` mirrors `getIncident`'s own-incident read gate
   * (`idParam: "id"`) as a record post-filter: each incident-id key is checked
   * against the caller's `incident.incident` read grant, exactly like
   * `listIncidents`' `listFilter`. Incidents with no updates are omitted.
   */
  getBulkIncidentUpdates: proc({
    ai: {
      label: "Get bulk incident updates",
      effect: "read",
      callAssistant: true,
      description:
        "Get the update timelines of several incidents in one call, keyed by incident id. Find the incident ids with {{tool:incident.list}}; internal updates appear only to callers allowed to see internal incident updates.",
    },
    userType: "public",
    access: [incidentAccess.incident.read],
    instanceAccess: { by: "record", key: "updates" },
    accessNote: {
      summary:
        "per-record read is gated above; ADDITIONALLY each incident's updates are " +
        "audience-graded in the handler - internal-audience updates and the authors " +
        "of other people's updates appear only to " +
        "a caller who holds the View internal incident updates rule or can MANAGE " +
        "that incident.",
    },
  })
    .route({ method: "POST" })
    .input(z.object({ incidentIds: z.array(ResourceIdSchema).max(200) }))
    .output(
      z.object({
        updates: z.record(z.string(), z.array(IncidentUpdateSchema)),
      }),
    ),

  /** Create a new incident */
  createIncident: proc({
    docs: {
      summary: "Report a new incident on one or more systems",
      sideEffects: [
        "Creates the incident (with its optional initial message) and writes an owning-team grant for the creator's team.",
        "Fires the incident created trigger for automations.",
        "Invalidates the incident caches for the affected systems and broadcasts a realtime refresh signal to open clients.",
        "Emits the `incident.incident.created` hook and the generic `core.resource.created` hook, which SLO downtime tracking consumes.",
        "Notifies everyone who follows the incident, an affected system, one of their groups or all incidents, with the title, severity and initial message.",
      ],
      notes: [
        "A team member needs the Responder role or higher on each referenced system, or a create grant on incidents. A role with the operate incidents rule may use any system.",
        "The incident can carry a health override that forces the affected systems' derived health.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create incident",
      effect: "mutate",
      names: {
        fromProblemIds: { noun: "problem", read: { procedure: "getProblem", plugin: "problems", args: { id: "$id" }, label: "{current.title}" } },
      },
      id: "incident.create",
      description: "Open a new incident affecting one or more systems. Provide a title, severity (minor/major/critical; a minor incident is shown to users as 'Informational'), and the affected systemIds. Find systemIds with the catalog read tools first. To open it for a problem (something going wrong, found with the problems read tools), pass fromProblemIds: the problems are linked to the incident and named in an internal update. Keep the title, description and initialMessage system-level (e.g. 'Payments degraded'), never naming checks or metrics, because they can appear on public status pages.",
      preview: {
        summary: "Create {input.severity} incident \"{input.title}\" affecting {input.systemIds.length} system(s){input.suppressNotifications? (notifications suppressed)}[, opened from {input.fromProblemIds.length} problem(s)].",
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    // CREATE-mode team ownership: the autoAuthMiddleware reads `input.teamId`
    // (optional) to resolve the owning team and, post-handler, writes a
    // team-scoped grant keyed `incident.incident / {incident.id}` via
    // `setResourceOwner`. The `idField: "id"` tells the middleware which field
    // of the response carries the new resource's id. Grants are keyed by
    // incident id, matching the `TeamAccessEditor` usage in IncidentEditor.
    // A team grant at OPERATE (Responder) or higher on every referenced system
    // authorizes it; the
    // result stays globally readable. Falls back to a per-type
    // create-capability grant when no parent gate matches.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id", parent: { type: catalogResourceTypes.system, idParam: "systemIds" } },
  })
    .input(CreateIncidentInputSchema)
    .output(IncidentWithSystemsSchema),

  /** Update an existing incident */
  updateIncident: proc({
    docs: {
      summary: "Change an incident's title, severity, status, systems or health override",
      sideEffects: [
        "Fires the incident updated trigger when state changed (the resolved trigger when it moves to resolved).",
        "Invalidates the incident caches for the affected systems and broadcasts a realtime refresh signal to open clients.",
        "Emits the `incident.incident.updated` hook (`incident.incident.resolved` when it moves to resolved) and the generic `core.resource.updated` hook, which SLO downtime tracking consumes.",
        "Notifies followers of the incident and its affected systems that the incident was updated.",
      ],
      notes: [
        "Systems newly added via `systemIds` need manage on each added system unless you hold the global manage rule.",
        "Repeating the call sends the follower notification again.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No incident has this id." },
      ],
    },
    ai: {
      label: "Update incident",
      effect: "mutate",
      id: "incident.update",
      description: "Update an existing incident by id with the provided fields (title, description, severity - stored as minor/major/critical, where minor is shown as 'Informational' - suppressNotifications, systemIds). Only provided fields change. Find the id with the incident read tools first.",
      preview: {
        summary: "Update {current.reference} \"{current.title}\".",
        current: {
          procedure: "getIncident",
          args: {
            id: "id",
          },
          notFound: "No incident found with that id. List incidents first to get a valid id.",
        },
        diff: {
          title: "title",
          description: "description",
          severity: "severity",
          suppressNotifications: "suppressNotifications",
          systemIds: "systemIds",
        },
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.manage],
    // Object-scoped: gate on the incident's OWN grant via the `id` input.
    // Overrides the rule's `idParam: "systemId"` (G9 bug — no `systemId` here).
    instanceAccess: { by: "id", idParam: "id" },
    accessNote: {
      summary:
        "systems newly added via `systemIds` require MANAGE on each added catalog system (the create.parent rule), unless the caller holds the global manage rule; already-attached systems need no extra check.",
    },
  })
    .route({ method: "PATCH" })
    .input(UpdateIncidentInputSchema)
    .output(IncidentWithSystemsSchema),

  /** Add a status update to an incident */
  addUpdate: proc({
    docs: {
      summary: "Post a status update on an incident, optionally changing its status",
      sideEffects: [
        "Appends the update to the incident timeline and, with `statusChange`, moves the incident to that status.",
        "Fires the incident updated trigger, or the resolved trigger on a transition to resolved.",
        "Invalidates the incident caches, broadcasts a realtime refresh signal to open clients. and emits the lifecycle hook.",
        "Notifies followers with the update message: \"resolved\" when it moves to resolved, \"reopened\" when it leaves resolved, otherwise \"updated\".",
      ],
      notes: [
        "An update with visibility `internal` never reaches followers.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Add incident update",
      effect: "mutate",
      description: "Post a status update (timeline entry) to an incident, optionally changing its status (investigating/identified/fixing/monitoring/resolved). Find the incidentId with the incident read tools first.",
      preview: {
        summary: "Post an update to {input.incidentId}[ (status -> {input.statusChange})].",
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    // Object-scoped: gate on the incident's OWN grant. This input carries the
    // incident id as `incidentId` (not `id`). Overrides the rule's
    // `idParam: "systemId"` (G9 bug — no `systemId` here).
    instanceAccess: { by: "id", idParam: "incidentId" },
  })
    .input(AddIncidentUpdateInputSchema)
    .output(IncidentUpdateSchema),

  /**
   * Edit a published update in place. Object-scoped on the OWNING incident via
   * `incidentId` (mirrors addUpdate), so a team-scoped incident manager may edit
   * updates on their own incident without the global rule. The handler scopes
   * the write by `incidentId`, and a `statusChange` edit on the LATEST update
   * re-derives the incident's status. Sets `editedAt`.
   */
  editUpdate: proc({
    docs: {
      summary: "Edit a posted incident update in place",
      sideEffects: [
        "Rewrites the update; editing the latest update's status re-derives the incident status.",
        "Invalidates the incident caches, broadcasts a realtime refresh signal to open clients. and emits the lifecycle hook.",
      ],
      notes: [
        "Subscribers are not notified again.",
        "With respond-only access you may edit only updates you posted; manage access edits any.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The incident or update does not exist." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Edit incident update",
      effect: "mutate",
      names: {
        id: { read: { procedure: "getIncident", args: { id: "incidentId" }, items: "updates", label: "{current.message}" } },
      },
      description:
        "Edit the message, status or visibility of an existing incident update in place. Find the incident id with {{tool:incident.list}} and the update id with {{tool:incident.get}}. Editing the latest update's status changes the incident status.",
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    instanceAccess: { by: "id", idParam: "incidentId" },
    accessNote: {
      summary:
        "ADDITIONALLY the handler lets a caller who can only RESPOND (operate " +
        "without manage on the incident) edit just the updates they posted " +
        "themselves; editing someone else's update needs MANAGE (global or a " +
        "manager of the incident).",
    },
  })
    .route({ method: "PATCH" })
    .input(EditIncidentUpdateInputSchema)
    .output(IncidentUpdateSchema),

  /**
   * Delete a published update. Object-scoped on the OWNING incident via
   * `incidentId` (mirrors removeLink); the handler scopes the delete by
   * `incidentId` so an update id cannot be paired with a foreign incident.
   */
  deleteUpdate: proc({
    docs: {
      summary: "Delete an update from an incident timeline",
      sideEffects: [
        "Removes the update; deleting the latest status-bearing update re-derives the incident status.",
        "Invalidates the incident caches, broadcasts a realtime refresh signal to open clients. and emits the lifecycle hook.",
      ],
      notes: [
        "Returns `success: false` when the incident or update does not exist.",
        "Subscribers are not notified.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete incident update",
      effect: "destructive",
      names: {
        id: { read: { procedure: "getIncident", args: { id: "incidentId" }, items: "updates", label: "{current.message}" } },
      },
      description: "Delete a published status update from an incident by update id and its owning incidentId. Destructive and cannot be undone. Find the update id and incidentId by reading the incident's details first.",
      preview: {
        summary: "Delete update \"{input.id}\" from {input.incidentId}. This is permanent.",
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.manage],
    instanceAccess: { by: "id", idParam: "incidentId" },
  })
    .route({ method: "DELETE" })
    .input(DeleteIncidentUpdateInputSchema)
    .output(z.object({ success: z.boolean() })),

  /** Resolve an incident (sets status to resolved) */
  resolveIncident: proc({
    docs: {
      summary: "Resolve an incident, optionally with a closing message",
      sideEffects: [
        "Sets the status to resolved and fires the incident resolved trigger.",
        "Invalidates the incident caches, broadcasts a realtime refresh signal to open clients. and emits the lifecycle hook.",
        "Notifies followers of the incident and its affected systems that the incident is resolved, including the message.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No incident has this id." },
      ],
    },
    ai: {
      label: "Resolve incident",
      effect: "mutate",
      id: "incident.resolve",
      description: "Mark an incident resolved by id, optionally with a final status-update message. Find the id with the incident read tools first.",
      preview: {
        summary: "Resolve {input.id}[ with message \"{input.message}\"].",
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    // Object-scoped: gate on the incident's OWN grant via the `id` input.
    // Overrides the rule's `idParam: "systemId"` (G9 bug — no `systemId` here).
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema, message: z.string().max(10_000).optional() }))
    .output(IncidentWithSystemsSchema),

  /** Add a link (e.g. Jira ticket, runbook) to an incident */
  addLink: proc({
    docs: {
      summary: "Attach a link (ticket, runbook) to an incident",
      sideEffects: [
        "Stores the link and invalidates the incident caches.",
      ],
      notes: [
        "No follower notification and no realtime signal.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No incident has this id." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Add incident link",
      effect: "mutate",
      description: "Attach a link (e.g. Jira ticket, runbook, status page) to an incident with an optional label and a URL. Find the incidentId with the incident read tools first.",
      preview: {
        summary: "Add link[ \"{input.label}\"] ({input.url}) to {input.incidentId}.",
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    // Object-scoped: gate on the incident's OWN grant via the `incidentId`
    // input. Overrides the rule's `idParam: "systemId"` (G9 bug).
    instanceAccess: { by: "id", idParam: "incidentId" },
  })
    .input(AddIncidentLinkInputSchema)
    .output(IncidentLinkSchema),

  /**
   * Edit a link in place. Object-scoped on the OWNING incident via
   * `incidentId` (mirrors removeLink), so a team-scoped incident manager may
   * edit links on their own incident without the global rule. The handler
   * additionally scopes the update by `incidentId`, so a link id cannot be
   * paired with a foreign incident the caller happens to manage.
   */
  updateLink: proc({
    docs: {
      summary: "Edit an incident link's label or URL",
      sideEffects: [
        "Updates the link and invalidates the incident caches.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The link does not exist." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update incident link",
      effect: "mutate",
      names: {
        id: { read: { procedure: "getIncident", args: { id: "incidentId" }, items: "links", label: "[{current.label} ]{current.url}" } },
      },
      description:
        "Change the label or URL of a link on an incident. Find the incident id with {{tool:incident.list}} and the link id with {{tool:incident.get}}.",
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    instanceAccess: { by: "id", idParam: "incidentId" },
  })
    .route({ method: "PATCH" })
    .input(UpdateIncidentLinkInputSchema)
    .output(IncidentLinkSchema),

  /** Remove a link from an incident */
  removeLink: proc({
    docs: {
      summary: "Remove a link from an incident",
      sideEffects: [
        "Deletes the link and invalidates the incident caches.",
      ],
      notes: [
        "Scoped to the incident: a link id of another incident matches nothing and returns `success: false`.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove incident link",
      effect: "destructive",
      names: {
        id: { read: { procedure: "getIncident", args: { id: "incidentId" }, items: "links", label: "[{current.label} ]{current.url}" } },
      },
      description: "Remove a link from an incident by link id and its owning incidentId. Destructive and cannot be undone. Find the link id and incidentId by reading the incident's details first.",
      preview: {
        summary: "Remove link {input.id} from {input.incidentId}. This is permanent.",
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    // Object-scoped on the OWNING incident via `incidentId` (mirrors addLink),
    // so a team-scoped incident manager may remove links on their own incident
    // without the global rule. The handler additionally scopes the delete by
    // `incidentId`, so a link id cannot be paired with a foreign incident the
    // caller happens to manage.
    instanceAccess: { by: "id", idParam: "incidentId" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema, incidentId: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  /** Link existing problems to an incident. */
  linkProblems: proc({
    docs: {
      summary: "Link problems to an incident",
      sideEffects: [
        "Links each problem to the incident (both pages show the link to readers of the other side).",
        "Posts one INTERNAL update naming the problems; it never reaches followers or status pages.",
        "From then on the problems' lifecycle (opened again, recovered, ...) is added to the incident timeline as internal updates.",
      ],
      notes: [
        "Linking a problem that is already linked does nothing.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No incident has this id." },
        { code: "FORBIDDEN", when: "The caller cannot read one of the problems; nothing is linked." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Link problems to incident",
      effect: "mutate",
      names: {
        problemIds: { noun: "problem", read: { procedure: "getProblem", plugin: "problems", args: { id: "$id" }, label: "{current.title}" } },
      },
      description:
        "Link one or more problems (things going wrong, e.g. a failing health check) to an existing incident, so the incident lists them and their recovery shows on its timeline. Find problem ids with {{tool:problems.listProblems}} and the incident id with {{tool:incident.list}}. To open a NEW incident for a problem use {{tool:incident.create}} with fromProblemIds instead.",
      preview: {
        summary: "Link {input.problemIds.length} problem(s) to {input.incidentId}.",
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    instanceAccess: { by: "id", idParam: "incidentId" },
    accessNote: {
      summary:
        "ADDITIONALLY the caller must be able to read every problem (each problem kind's own read gate); otherwise FORBIDDEN and nothing is linked.",
    },
  })
    .input(LinkIncidentProblemsInputSchema)
    .output(z.object({ linked: z.number().int() })),

  /** Remove the link between an incident and a problem. */
  unlinkProblem: proc({
    docs: {
      summary: "Unlink a problem from an incident",
      sideEffects: [
        "Removes the link; the problem's lifecycle no longer reaches the incident timeline.",
      ],
      notes: [
        "Updates already on the timeline stay. Returns `success: false` when they were not linked.",
      ],
      errors: [
        { code: "FORBIDDEN", when: "The caller cannot read the problem." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Unlink problem from incident",
      effect: "mutate",
      names: {
        problemId: { noun: "problem", read: { procedure: "getProblem", plugin: "problems", args: { id: "$id" }, label: "{current.title}" } },
      },
      description:
        "Unlink a problem from an incident (the incident stops listing it). Find the linked problems with {{tool:problems.listLinkedProblems}} (linkTypeId incident.incident).",
      preview: {
        summary: "Unlink problem {input.problemId} from {input.incidentId}.",
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    instanceAccess: { by: "id", idParam: "incidentId" },
    accessNote: {
      summary:
        "ADDITIONALLY the caller must be able to read the problem (its kind's own read gate); otherwise FORBIDDEN.",
    },
  })
    .route({ method: "DELETE" })
    .input(UnlinkIncidentProblemInputSchema)
    .output(z.object({ success: z.boolean() })),

  /** Delete an incident */
  deleteIncident: proc({
    docs: {
      summary: "Permanently delete an incident",
      sideEffects: [
        "Deletes the incident with its updates and links, and removes its team grants.",
        "Invalidates the incident caches, broadcasts a realtime refresh signal to open clients. and emits the lifecycle hook with action deleted.",
      ],
      notes: [
        "Returns `success: false` when the incident does not exist.",
        "Subscribers are not notified; resolve the incident instead to tell them it is over.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete incident",
      effect: "destructive",
      id: "incident.delete",
      description: "Delete an incident by id. Destructive and cannot be undone: it also removes the incident's updates, links, and system associations. Find the id with the incident read tools first.",
      preview: {
        summary: "Delete {current.reference} \"{current.title}\" (severity {current.severity}). This is permanent and also removes its updates, links, and system associations.",
        current: {
          procedure: "getIncident",
          args: {
            id: "id",
          },
          notFound: "No incident found with that id. List incidents first to get a valid id.",
        },
      },
    },
    userType: "authenticated",
    access: [incidentAccess.incident.manage],
    // Object-scoped: gate on the incident's OWN grant via the `id` input.
    // Overrides the rule's `idParam: "systemId"` (G9 bug — no `systemId` here).
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: incidentResourceTypes.incident, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  /**
   * Mass-delete incidents, authorizing EACH id against the caller's manage
   * grant. The `bulk` instance-access mode pre-partitions `input.ids`
   * into the caller's manageable subset (global rule OR per-incident team
   * grant) and the denied remainder BEFORE the handler runs, so an
   * unauthorized id is never deleted. Returns a per-id result so the frontend
   * can report partial success; a denied id is reported as `forbidden`, never a
   * hard failure of the whole batch.
   */
  bulkDeleteIncidents: proc({
    docs: {
      summary: "Delete several incidents at once",
      sideEffects: [
        "Each deleted incident has the same effects as `deleteIncident`.",
      ],
      notes: [
        "Only incidents you can manage are deleted; others are reported per id as forbidden.",
        "Missing ids are reported, not fatal.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Bulk delete incidents",
      effect: "destructive",
      description:
        "Permanently delete several incidents at once, including their updates and links. Returns a per-id result; ids the caller cannot manage are reported as forbidden. Find the ids with {{tool:incident.list}}.",
    },
    userType: "authenticated",
    access: [incidentAccess.incident.manage],
    instanceAccess: { by: "bulk", idsParam: "ids" },
    deletes: { resourceType: incidentResourceTypes.incident, resultsKey: "results" },
  })
    .route({ method: "POST" })
    .input(BulkIncidentIdsInputSchema)
    .output(z.object({ results: z.array(BulkIncidentActionResultSchema) })),

  /**
   * Mass-resolve incidents (mirrors the single-item `resolveIncident`: status →
   * resolved). Authorizes EACH id against the caller's manage grant via the
   * `bulk` mode; only authorized ids are resolved and a per-id result is
   * returned. Already-resolved or missing ids are reported, never fatal.
   */
  bulkResolveIncidents: proc({
    docs: {
      summary: "Resolve several incidents at once with an optional shared message",
      sideEffects: [
        "Each resolved incident has the same effects as `resolveIncident`, including follower notifications.",
      ],
      notes: [
        "Only incidents you can manage are resolved; others are reported per id as forbidden.",
        "Already-resolved or missing ids are reported, not fatal.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Bulk resolve incidents",
      effect: "mutate",
      description:
        "Resolve several incidents at once, optionally with a shared message. Returns a per-id result; already-resolved or forbidden ids are reported, not fatal. Find the ids with {{tool:incident.list}}.",
    },
    userType: "authenticated",
    access: [incidentAccess.incident.operate],
    instanceAccess: { by: "bulk", idsParam: "ids" },
  })
    .route({ method: "POST" })
    .input(BulkResolveIncidentsInputSchema)
    .output(z.object({ results: z.array(BulkIncidentActionResultSchema) })),

  /**
   * Check if a system has an active incident with notification suppression enabled.
   * Used by the health check system to suppress notifications during acknowledged incidents.
   */
  hasActiveIncidentWithSuppression: proc({
    docs: {
      summary: "Check whether a system has an active incident that suppresses notifications (service only)",
      description: "Backend-to-backend read used to mute health notifications while a suppressing incident is open.",
    },
    operationType: "query",
    userType: "service",
    access: [incidentAccess.incident.read],
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(z.object({ suppressed: z.boolean() })),

  /**
   * Return, for each requested system, the health overrides contributed by its
   * currently ACTIVE incidents (status != resolved, `healthOverride` set).
   * Server-to-server read used by `@checkstack/healthcheck-backend` to fold
   * incident overrides into a system's derived health via worst-wins. Systems
   * with no active override are omitted from the record. Resolved incidents
   * never appear, so an override auto-lifts the moment its incident resolves.
   */
  getActiveHealthOverrides: proc({
    docs: {
      summary: "Read the health overrides of active incidents for a set of systems (service only)",
      description: "Used by the health-check plugin to fold incident overrides into a system's derived health, worst status wins. Deliberately uncached so an override lifts the moment an incident is edited or resolved.",
      notes: [
        "At most 1000 system ids per call; uses POST so the ids travel in the body.",
      ],
    },
    operationType: "query",
    userType: "service",
    access: [incidentAccess.incident.read],
  })
    .route({ method: "POST" })
    .input(z.object({ systemIds: z.array(ResourceIdSchema).max(1000) }))
    .output(
      z.object({
        overrides: z.record(z.string(), z.array(SystemHealthOverrideSchema)),
      }),
    ),
};

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(IncidentApi);
export const IncidentApi = createClientDefinition({ plugin: pluginMetadata, contract: incidentContract });
