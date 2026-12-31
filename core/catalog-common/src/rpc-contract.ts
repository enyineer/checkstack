import { createClientDefinition, proc, ResourceIdSchema, requiredMessage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { linkUrlSchema } from "./link-url";
import {
  SystemSchema,
  GroupSchema,
  SystemContactSchema,
  ContactTypeSchema,
  SystemLinkSchema,
  EnvironmentSchema,
  CreateEnvironmentSchema,
  UpdateEnvironmentSchema,
  SetDefaultEnvironmentInputSchema,
  SetDefaultEnvironmentOutputSchema,
} from "./types";
import { catalogAccess, catalogResourceTypes } from "./access";
import {
  GetSystemActivityInputSchema,
  GetSystemSituationInputSchema,
  SystemActivityPageSchema,
  SystemSituationSchema,
} from "./system-situation";

// Shared catalog display-name validation. Bare `z.string()` previously let
// empty, whitespace-only, and unbounded (100KB+) names through to the DB - the
// huge ones surfaced as 500s (parameter binding blew up), the empty ones as
// confusing rows. Trim first so " " collapses to "" and fails `.min(1)`; cap at
// 200 chars (well inside the `systems.name` unique btree index limit).
const NameSchema = z
  .string()
  .trim()
  .min(1, requiredMessage({ field: "name" }))
  .max(200, "Use at most 200 characters.");

/** A catalog resource id: non-empty and bounded, so no input is unbounded. */

const EnvironmentIdInputSchema = z.object({
  environmentId: ResourceIdSchema.describe("Id of the environment."),
});

const SystemIdInputSchema = z.object({
  systemId: ResourceIdSchema.describe(
    "Id of the system (a UUID from the system list, not its name).",
  ),
});

const BulkDeleteInputSchema = z.object({
  ids: z
    .array(ResourceIdSchema)
    .min(1, requiredMessage({ field: "at least one item", verb: "choose" }))
    .max(1000)
    .describe("Ids to delete."),
});

/** What happened to one id of a bulk delete. */
export const CatalogBulkDeleteStatusSchema = z.enum([
  "deleted",
  "notFound",
  "forbidden",
  "managedInGit",
  "error",
]);
export type CatalogBulkDeleteStatus = z.infer<
  typeof CatalogBulkDeleteStatusSchema
>;

const BulkDeleteResultSchema = z.object({
  id: z.string(),
  status: CatalogBulkDeleteStatusSchema,
});
/** One id of a bulk delete and what happened to it. */
export type CatalogBulkDeleteResult = z.infer<typeof BulkDeleteResultSchema>;

const BulkDeleteOutputSchema = z.object({
  results: z.array(BulkDeleteResultSchema),
});

const DescriptionSchema = z.string().max(10_000);

const MetadataSchema = z.record(z.string(), z.unknown());

// Input schemas that match the service layer expectations
export const CreateSystemInputSchema = z.object({
  name: NameSchema.describe("Display name of the system. Must be unique."),
  description: DescriptionSchema.optional().describe(
    "What the system is and does.",
  ),
  metadata: MetadataSchema.optional().describe(
    "Optional free-form key/value custom fields for this system. Each key becomes available in health-check config templates as `{{ system.metadata.<key> }}` - e.g. set `baseUrl` so a check's URL can reference `{{ system.metadata.baseUrl }}`. Set only keys the user explicitly asks to store; do not invent keys or use this to tag, label, categorize or group systems (use groups and environments to organize). Omit this field entirely when the user gives no specific key/value pairs.",
  ),
  // Optional requested owning-team id consumed by autoAuthMiddleware's
  // create-mode (instanceAccess.create.teamIdParam). Existing callers that
  // omit it are unaffected; the middleware — not the handler — reads this
  // field. The handler MUST destructure it out before passing data to the
  // service layer (the `systems` table has no `teamId` column).
  teamId: ResourceIdSchema.optional().describe(
    "Id of the team that owns the new system. Required for callers who hold a team grant instead of the global rule.",
  ),
});

const UpdateSystemInputSchema = z.object({
  id: ResourceIdSchema.describe("Id of the system to change."),
  data: z.object({
    name: NameSchema.optional().describe("New display name."),
    description: DescriptionSchema.nullable()
      .optional()
      .describe("New description, or null to clear it."),
    metadata: MetadataSchema.nullable()
      .optional()
      .describe(
        "Replaces the system's free-form key/value custom fields. Each key becomes available in health-check config templates as `{{ system.metadata.<key> }}` (e.g. `{{ system.metadata.baseUrl }}`). Pass the full desired set (it is not merged); pass null or {} to clear all fields. Set only keys the user explicitly asks to store; do not invent keys or use this to tag, label or group systems (use groups and environments). Omit this field to leave the existing fields unchanged.",
      ),
  }),
});

export const CreateGroupInputSchema = z.object({
  name: NameSchema.describe("Display name of the group. Must be unique."),
  metadata: MetadataSchema.optional().describe(
    "Free-form key/value metadata attached to the group.",
  ),
  // Optional requested owning-team id, consumed by the create-mode middleware
  // (instanceAccess.create.teamIdParam) - NOT by the handler, which destructures
  // it out before the service call (the `groups` table has no `teamId` column).
  teamId: ResourceIdSchema.optional().describe(
    "Id of the team that owns the new group. Required for callers who hold a team grant instead of the global rule.",
  ),
});

const UpdateGroupInputSchema = z.object({
  id: ResourceIdSchema.describe("Id of the group to change."),
  data: z.object({
    name: NameSchema.optional().describe("New display name."),
    metadata: MetadataSchema.nullable()
      .optional()
      .describe("New metadata (replaces the old one), or null to clear it."),
  }),
});

/**
 * Optional name search + cap shared by the catalog list reads. Both fields are
 * optional and the whole input may be omitted, so existing callers that send
 * nothing keep today's "everything" behavior.
 */
export const CatalogListFilterSchema = z
  .object({
    query: z
      .string()
      .max(200)
      .optional()
      .describe(
        "Case-insensitive name substring. Use it to resolve a name to an id.",
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(500)
      .optional()
      .describe("Maximum number of rows to return."),
  })
  .optional();

// Catalog RPC Contract using oRPC's contract-first pattern
export const catalogContract = {
  // ==========================================================================
  // ENTITY READ ENDPOINTS (userType: "public" - accessible by anyone with access)
  // ==========================================================================

  getEntities: proc({
    ai: {
      label: "Get catalog topology",
      effect: "read",
      callAssistant: true,
      description:
        "Get the whole catalog topology in one call: every system and every group with its member system ids. Prefer {{tool:catalog.listSystems}} with a query when you only need to resolve a name to an id.",
    },
    userType: "public",
    access: [catalogAccess.system.read],
    // Filters the systems array to those the caller has access to; each system has .id.
    instanceAccess: { by: "listFilter" },
    accessNote: {
      summary:
        "group `systemIds` omit member systems the caller cannot read (counted in `hiddenSystemCount`).",
    },
  }).output(
    z.object({
      systems: z.array(SystemSchema),
      groups: z.array(GroupSchema),
    }),
  ),

  listSystems: proc({
    ai: {
      label: "List systems",
      effect: "read",
      callAssistant: true,
      callAssistantFirst: true,
      callAssistantNameLookup: {
        fact: "system",
        variable: "system.name",
        input: "query",
        items: "systems",
        id: "id",
        name: "name",
      },
      id: "catalog.listSystems",
      description:
        "List the systems (services and resources) with their ids and names. Pass query (a case-insensitive name substring) to resolve a system name to the id that other tools require, and limit to cap the rows. For one system's environments, links, contacts and groups use {{tool:catalog.getSystem}} and the related reads it names.",
      core: true,
    },
    userType: "public",
    access: [catalogAccess.system.read],
    // Output is { systems: SystemSchema[] }; each item has .id = system id.
    instanceAccess: { by: "listFilter" },
  })
    .input(CatalogListFilterSchema)
    .output(z.object({ systems: z.array(SystemSchema) })),

  getSystem: proc({
    ai: {
      label: "Get system",
      effect: "read",
      callAssistant: true,
      description:
        "Get one system by id with its name, description and metadata. Find the id with {{tool:catalog.listSystems}}. Its environments, links, contacts and groups are separate reads: {{tool:catalog.listSystemEnvironments}}, {{tool:catalog.listSystemLinks}}, {{tool:catalog.listSystemContacts}} and {{tool:catalog.listSystemGroups}}.",
    },
    userType: "public",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .input(SystemIdInputSchema)
    .output(SystemSchema.nullable()),

  listGroups: proc({
    ai: {
      label: "List groups",
      effect: "read",
      callAssistant: true,
      id: "catalog.listGroups",
      description:
        "List the system groups with their ids and names. Pass query (a case-insensitive name substring) to resolve a group name to its id, and limit to cap the rows.",
    },
    userType: "public",
    access: [catalogAccess.group.read],
    // Groups are a SHARED browse facet: reads stay public (everyone sees every
    // group), only writes are team-scoped. `global: true` is the deliberate
    // "this read is not team-filtered" marker (the group WRITE procs mark
    // catalog.group scopable, so the boot validator requires an explicit
    // decision here).
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "group `systemIds` omit member systems the caller cannot read (counted in `hiddenSystemCount`).",
    },
  })
    .input(CatalogListFilterSchema)
    .output(z.array(GroupSchema)),

  /**
   * Returns the catalog groups a system belongs to. Used by host plugins
   * (catalog) and emitting plugins (e.g. anomaly) to show which groups
   * a system is followed through. Server-side join — no
   * client-side filtering of `listGroups()` needed.
   */
  listSystemGroups: proc({
    ai: {
      label: "List system groups",
      effect: "read",
      callAssistant: true,
      description:
        "List the groups a system belongs to. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "id", idParam: "systemId" },
    accessNote: {
      summary:
        "group `systemIds` omit member systems the caller cannot read (counted in `hiddenSystemCount`).",
    },
  })
    .input(SystemIdInputSchema)
    .output(z.array(GroupSchema)),

  // ==========================================================================
  // SYSTEM HUB READS (one call each, fanned out over the hub contributors)
  // ==========================================================================

  getSystemSituation: proc({
    ai: {
      label: "Get system situation",
      effect: "read",
      callAssistant: true,
      callAssistantFirst: true,
      callAssistantFacts: { systemId: "system" },
      description:
        "Get the current situation of one system in one call: its status and since when, the status per environment, which health checks, SLOs or anomalies are failing (from which locations, with the last result), the linked open incidents and maintenance windows, and how many dependent systems and status page components are affected. Resolve the system id with {{tool:catalog.listSystems}}. For problems across all systems use {{tool:system.issues}}; for what changed recently use {{tool:catalog.getSystemActivity}}. A source in coverage.failedSources could not be read (an error or a timeout): say so (for 'healthcheck': the health checks could not be read) and never report the system as fine then.",
    },
    userType: "public",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "id", idParam: "systemId" },
    accessNote: {
      summary:
        "each section comes from a source the caller must be able to read for this system (health status, incidents, maintenance, dependencies, SLOs, anomalies, status pages); sources the caller may not read are listed in coverage.inaccessibleSources instead of being reported as clear; downstream systems the caller cannot read are counted in reach.hiddenDownstreamCount and never named.",
    },
  })
    .input(GetSystemSituationInputSchema)
    .output(SystemSituationSchema),

  getSystemActivity: proc({
    ai: {
      label: "Get system activity",
      effect: "read",
      callAssistant: true,
      callAssistantFirst: true,
      description:
        "List the recent changes and events of one system, newest first: status changes, incidents opened or resolved, maintenance windows, automation runs, GitOps syncs, health check configuration edits and dependency changes. Use it to answer what changed before a system broke. Page backwards with before. Resolve the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "id", idParam: "systemId" },
    accessNote: {
      summary:
        "entries from a source the caller may not read for this system are omitted and the source is listed in coverage.inaccessibleSources; automation runs, GitOps syncs and status pages are read with the caller's own permissions.",
    },
  })
    .input(GetSystemActivityInputSchema)
    .output(SystemActivityPageSchema),

  // ==========================================================================
  // SYSTEM MANAGEMENT (userType: "authenticated" with manage access)
  // ==========================================================================

  createSystem: proc({
    docs: {
      summary: "Create a system in the catalog",
      sideEffects: [
        "Creates the system and writes an owning-team grant for the creator's team (the optional `teamId`).",
        "Fires the catalog created trigger for automations.",
        "Registers the system as a notification resource so users can follow it, and links it to its groups so their followers are covered.",
        "Invalidates the catalog topology cache and broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "System names are unique.",
      ],
      errors: [
        { code: "CONFLICT", when: "A system with this name already exists." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Create system",
      effect: "mutate",
      description: "Create a new system (a service or resource) in the catalog with a name, optional description, and optional free-form metadata custom fields (which surface in health-check config templates as {{ system.metadata.<key> }}; set them only when the user names specific key/value pairs). A system usually pairs 1-1 with a single health check (create and assign it with {{tool:healthcheck.propose}} and assignToSystemId). To monitor the same system across deployment stages, attach environments ({{tool:catalog.createEnvironment}} and {{tool:catalog.setSystemEnvironments}}) instead of creating a separate system per environment.",
      preview: {
        summary: "Create system \"{input.name}\"[ ({input.description})].",
      },
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    // Create-mode team ownership: middleware pre-handler checks create-capability
    // grants (or falls back to global-manage), resolves the owning team from
    // `input.teamId`, and post-handler writes a teamOnly grant keyed by
    // `catalog.system` / `response.id`. idField "id" matches SystemSchema.id.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  })
    .input(CreateSystemInputSchema)
    .output(SystemSchema),

  // The `system.manage` rule carries `idParam: "systemId"`, but this proc
  // targets a system by its own `id` field (not `systemId`). Override the
  // instance keying so the middleware checks manage access to THAT system's
  // grant (resourceType "catalog.system", resourceId = system id). Without
  // this override the middleware looks for a non-existent `input.systemId`,
  // finds nothing, and silently skips the per-system check (the G9 gap).
  updateSystem: proc({
    gitops: { kind: "System", idParam: "id" },
    docs: {
      summary: "Change a system's name, description or metadata",
      sideEffects: [
        "Fires the catalog updated trigger when something actually changed; a save with no difference fires nothing.",
        "Refreshes the system's display name in the notification registry when the name changes.",
        "Invalidates the catalog topology cache and broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Partial update: only the fields you send change.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No system has this id." },
        { code: "CONFLICT", when: "Another system already uses the new name." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update system",
      effect: "mutate",
      description: "Update an existing system by id with a partial body (only provided fields change). Find the id with the catalog read tools first.",
      preview: {
        summary: "Update system \"{current.name}\".",
        current: {
          procedure: "getSystem",
          args: {
            systemId: "id",
          },
          notFound: "No system found with that id. List systems first to get a valid id.",
        },
        diff: {
          name: "data.name",
          description: "data.description",
          metadata: "data.metadata",
        },
      },
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(UpdateSystemInputSchema)
    .output(SystemSchema),

  // Input reshaped from a bare `z.string()` to `{ id }` so the per-system
  // manage check can resolve the target id by field name (the middleware
  // reads `idParam` off a named object field; a bare string has no field to
  // point at, so scoping was impossible before). Keystone G9 fix: deleting a
  // system now requires manage on THAT system.
  deleteSystem: proc({
    gitops: { kind: "System", idParam: "id" },
    docs: {
      summary: "Delete a system and clean up everything attached to it",
      sideEffects: [
        "Deletes the system; its contacts, links and group and environment memberships are removed with it.",
        "Removes the system's team grants and its notification resource.",
        "Fires the catalog deleted trigger; the incident, maintenance, dependency, SLO, health-check, anomaly, dashboard, stream and problems plugins react by removing their own records for the system. Incidents and maintenance windows that targeted it stay, with one system fewer. What was private only through this system becomes private itself, and the teams of the system keep the role they had on it.",
        "Invalidates the topology and contacts caches and broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Idempotent: succeeds (`{ success: true }`) even when no system has this id, so a success does not prove the system existed. Read it first with `getSystem` (which returns `null` when missing) if you need to know.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete system",
      effect: "destructive",
      description: "Delete a system by id. Destructive and cannot be undone: it also removes the system's group memberships and associations. Succeeds even when the id does not exist, so read it first ({{tool:catalog.getSystem}} returns null when missing) if you need to know. Find the id with the catalog read tools first.",
      preview: {
        summary: "Delete system \"{current.name}\". This is permanent and also removes its group memberships and associations.",
        current: {
          procedure: "getSystem",
          args: {
            systemId: "id",
          },
          notFound: "No system found with that id. List systems first to get a valid id.",
        },
      },
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: catalogResourceTypes.system, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema.describe("Id of the system to delete.") }))
    .output(z.object({ success: z.boolean() })),

  /**
   * Delete several systems in ONE request. The `bulk` mode splits `input.ids`
   * into what the caller may manage and the rest before the handler runs, and
   * every id gets its own result.
   */
  bulkDeleteSystems: proc({
    docs: {
      summary: "Delete several systems at once",
      sideEffects: [
        "Each deleted system has the same effects as `deleteSystem`.",
      ],
      notes: [
        "Every id gets a result: `deleted`, `notFound`, `forbidden` (you cannot manage it), `managedInGit` or `error`. One that fails does not stop the others.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete several systems",
      effect: "destructive",
      description:
        "Delete several systems by id in one call. Destructive and cannot be undone: it also removes their group memberships and associations. Returns one result per id; ids you cannot manage or that are managed in Git are skipped and reported. Find the ids with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "bulk", idsParam: "ids" },
    deletes: { resourceType: catalogResourceTypes.system, resultsKey: "results" },
  })
    .route({ method: "POST" })
    .input(BulkDeleteInputSchema)
    .output(BulkDeleteOutputSchema),

  // ==========================================================================
  // SYSTEM CONTACTS MANAGEMENT
  // ==========================================================================

  // Gated to authenticated callers: contacts carry PII (userId, userName,
  // userEmail). A "public" read leaked those to anonymous status-page visitors.
  // The detail-page UI renders "No contacts assigned" when this returns empty,
  // so anonymous viewers degrade gracefully rather than erroring.
  listSystemContacts: proc({
    ai: {
      label: "List system contacts",
      effect: "read",
      callAssistant: true,
      description:
        "List the contacts (people or email addresses) assigned to a system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .input(SystemIdInputSchema)
    .output(z.array(SystemContactSchema)),

  addSystemContact: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Add a user or mailbox contact to a system",
      sideEffects: [
        "Stores the contact and invalidates the system's cached contacts.",
      ],
      notes: [
        "A `user` contact needs `userId`; a `mailbox` contact needs `email` (BAD_REQUEST otherwise).",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Add system contact",
      effect: "mutate",
      description:
        "Assign a contact to a system, either a platform user (userId) or a plain email address. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.describe("Id of the system."),
        type: ContactTypeSchema.describe(
          "user for a platform user (pass userId), mailbox for a plain email address (pass email).",
        ),
        userId: ResourceIdSchema.optional().describe(
          "Platform user id. Required when type is user.",
        ),
        email: z
          .string()
          .email()
          .max(320)
          .optional()
          .describe("Email address. Required when type is mailbox."),
        label: z
          .string()
          .max(120)
          .optional()
          .describe("Role of the contact, for example On-call."),
      }),
    )
    .output(SystemContactSchema),

  // Input reshaped from a bare `z.string()` (the contact id) to
  // `{ id, systemId }` so the per-system manage check can resolve the parent
  // system. Removing a contact is scoped by its PARENT system, not the
  // contact id (grants are keyed on "catalog.system"), so `idParam` points at
  // `systemId`. The frontend already holds the systemId, so passing it is free.
  removeSystemContact: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Remove a contact from a system",
      sideEffects: [
        "Deletes the contact and invalidates the system's cached contacts.",
      ],
      notes: [
        "Scoped to both the contact id and the system id; returns `success: false` when it does not match.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove system contact",
      effect: "destructive",
      names: {
        id: { noun: "contact", read: { procedure: "listSystemContacts", args: { systemId: "systemId" }, label: "{current.type} contact[ {current.userName}][ {current.label}][ {current.email}]" } },
      },
      description:
        "Remove a contact from a system. Get the contact id and the system id from {{tool:catalog.listSystemContacts}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the item to remove."),
        systemId: ResourceIdSchema.describe("Id of the system it belongs to."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  // ==========================================================================
  // SYSTEM LINKS MANAGEMENT
  // Free-form URLs (Jira boards, dashboards, runbooks) attached to a system.
  // ==========================================================================

  listSystemLinks: proc({
    ai: {
      label: "List system links",
      effect: "read",
      callAssistant: true,
      description:
        "List the external links (runbooks, dashboards, boards) attached to a system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .input(SystemIdInputSchema)
    .output(z.array(SystemLinkSchema)),

  addSystemLink: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Add a link (runbook, dashboard, repo) to a system",
      sideEffects: [
        "Stores the link and invalidates the system's cached links.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Add system link",
      effect: "mutate",
      description:
        "Attach an external link (a URL with an optional label) to a system. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.describe("Id of the system."),
        label: z
          .string()
          .max(120)
          .optional()
          .describe("Text shown for the link."),
        url: linkUrlSchema.describe("The link target (http or https)."),
      }),
    )
    .output(SystemLinkSchema),

  // Edit a link in place. Scoped by its PARENT system (grants are keyed on
  // "catalog.system"), so `idParam` points at `systemId`; the handler
  // additionally scopes the update by `systemId` (anti-spoof), so a link id
  // cannot be paired with a foreign system the caller manages. Only the
  // provided fields change.
  updateSystemLink: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Edit a system link's label or URL",
      sideEffects: [
        "Updates the link and invalidates the system's cached links.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The link does not exist on this system." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update system link",
      effect: "mutate",
      names: {
        id: { noun: "link", read: { procedure: "listSystemLinks", args: { systemId: "systemId" }, label: "[{current.label} ]{current.url}" } },
      },
      description:
        "Change the label or URL of a link on a system. Get the link id from {{tool:catalog.listSystemLinks}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the link to change."),
        systemId: ResourceIdSchema.describe("Id of the system the link belongs to."),
        label: z
          .string()
          .max(120)
          .nullable()
          .optional()
          .describe("New link text. null removes it; omit it to keep it."),
        url: linkUrlSchema.optional().describe("New link target."),
      }),
    )
    .output(SystemLinkSchema),

  // Input reshaped from a bare `z.string()` (the link id) to
  // `{ id, systemId }` so the per-system manage check can resolve the parent
  // system. Removing a link is scoped by its PARENT system (grants are keyed
  // on "catalog.system"), so `idParam` points at `systemId`. The frontend
  // already holds the systemId.
  removeSystemLink: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Remove a link from a system",
      sideEffects: [
        "Deletes the link and invalidates the system's cached links.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove system link",
      effect: "destructive",
      names: {
        id: { noun: "link", read: { procedure: "listSystemLinks", args: { systemId: "systemId" }, label: "[{current.label} ]{current.url}" } },
      },
      description:
        "Remove a link from a system. Get the link id from {{tool:catalog.listSystemLinks}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the item to remove."),
        systemId: ResourceIdSchema.describe("Id of the system it belongs to."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  // ==========================================================================
  // GROUP MANAGEMENT (userType: "authenticated" with manage access)
  // ==========================================================================

  createGroup: proc({
    docs: {
      summary: "Create a group for organizing systems",
      sideEffects: [
        "Creates the group and writes an owning-team grant for the creator's team.",
        "Fires the group created trigger for automations.",
        "Registers the group as a notification resource, so following a group covers its member systems.",
        "Invalidates the catalog topology cache and broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "A new group has no systems; add them with `addSystemToGroup`.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create group",
      effect: "mutate",
      description: "Create a new system group in the catalog with a name and optional metadata.",
      preview: {
        summary: "Create group \"{input.name}\".",
      },
    },
    userType: "authenticated",
    access: [catalogAccess.group.manage],
    // Create-mode team ownership (mirror of createSystem): the middleware
    // resolves the owning team from `input.teamId` and writes a `catalog.group`
    // owner grant for the created id. `alsoAcceptCreatorOf: ["catalog.system"]`
    // lets a caller who may create SYSTEMS also create groups (sibling
    // self-service) without a separate group creator grant.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id", alsoAcceptCreatorOf: [catalogResourceTypes.system] },
  })
    .input(CreateGroupInputSchema)
    .output(GroupSchema),

  // Per-instance manage: scoped to the target group's own `catalog.group` grant.
  updateGroup: proc({
    gitops: { kind: "Group", idParam: "id" },
    docs: {
      summary: "Change a group's name or metadata",
      sideEffects: [
        "Refreshes the group's display name in the notification registry when the name changes.",
        "Invalidates the catalog topology cache and broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Partial update: only the fields you send change.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No group has this id." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update group",
      effect: "mutate",
      description: "Update an existing group by id with a partial body (only provided fields change). Find the id with the catalog read tools first.",
      preview: {
        summary: "Update group \"{current.name}\".",
        current: {
          procedure: "listGroups",
          args: {},
          match: {
            field: "id",
            input: "id",
          },
          notFound: "No group found with that id. List groups first to get a valid id.",
        },
        diff: {
          name: "data.name",
          metadata: "data.metadata",
        },
      },
    },
    userType: "authenticated",
    access: [catalogAccess.group.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(UpdateGroupInputSchema)
    .output(GroupSchema),

  // Input reshaped from a bare `z.string()` to `{ id }` so the per-group manage
  // check can resolve the target id by field name (`idParam` reads a named
  // object field; a bare string has no field to point at). Mirrors the
  // deleteSystem G9 reshape.
  deleteGroup: proc({
    gitops: { kind: "Group", idParam: "id" },
    docs: {
      summary: "Delete a group (its systems are kept)",
      sideEffects: [
        "Deletes the group; its memberships are removed and member systems are kept.",
        "Removes the group's team grants and notification resource.",
        "Fires the group deleted trigger for automations.",
        "Invalidates the catalog topology cache and broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete group",
      effect: "destructive",
      description: "Delete a group by id. Destructive and cannot be undone: it also removes the group's system memberships. Find the id with the catalog read tools first.",
      preview: {
        summary: "Delete group \"{current.name}\". This is permanent and also removes its system memberships.",
        current: {
          procedure: "listGroups",
          args: {},
          match: {
            field: "id",
            input: "id",
          },
          notFound: "No group found with that id. List groups first to get a valid id.",
        },
      },
    },
    userType: "authenticated",
    access: [catalogAccess.group.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: catalogResourceTypes.group, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema.describe("Id of the group to delete.") }))
    .output(z.object({ success: z.boolean() })),

  /**
   * Delete several groups in ONE request. The `bulk` mode splits `input.ids`
   * into what the caller may manage and the rest before the handler runs, and
   * every id gets its own result.
   */
  bulkDeleteGroups: proc({
    docs: {
      summary: "Delete several groups at once",
      sideEffects: [
        "Each deleted group has the same effects as `deleteGroup`.",
      ],
      notes: [
        "Every id gets a result: `deleted`, `notFound`, `forbidden` (you cannot manage it), `managedInGit` or `error`. One that fails does not stop the others.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete several groups",
      effect: "destructive",
      description:
        "Delete several groups by id in one call. Destructive and cannot be undone; the systems in them stay. Returns one result per id; ids you cannot manage or that are managed in Git are skipped and reported. Find the ids with {{tool:catalog.listGroups}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.group.manage],
    instanceAccess: { by: "bulk", idsParam: "ids" },
    deletes: { resourceType: catalogResourceTypes.group, resultsKey: "results" },
  })
    .route({ method: "POST" })
    .input(BulkDeleteInputSchema)
    .output(BulkDeleteOutputSchema),

  /**
   * Persist a new browse order for groups. `orderedIds` lists group ids in the
   * desired order; each is assigned a `sortOrder` equal to its index. Reorder
   * rewrites the SINGLE global `sortOrder` column for ALL groups at once - there
   * is no per-team ordering to scope to - so it stays a global-admin operation:
   * `global: true` requires the global group manage rule. (Per-instance
   * create/edit/delete are team-scoped; only this cross-cutting reorder is not.)
   */
  reorderGroups: proc({
    docs: {
      summary: "Save a new browse order for groups",
      sideEffects: [
        "Persists the order given in `orderedIds`.",
        "Invalidates the catalog topology cache and broadcasts a realtime `catalog.changed` signal.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Reorder groups",
      effect: "mutate",
      names: {
        orderedIds: { resource: "catalog.group", noun: "group" },
      },
      description:
        "Set the display order of all groups. Pass every group id in the desired order; ids come from {{tool:catalog.listGroups}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.group.manage],
    instanceAccess: { by: "global" },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        orderedIds: z
          .array(ResourceIdSchema)
          .max(1000)
          .describe("Every group id, in the desired order."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  // ==========================================================================
  // SYSTEM-GROUP RELATIONSHIPS (userType: "authenticated" with manage access)
  // ==========================================================================

  // Group membership mutations are scoped by the PARENT system (groups are
  // global). The `system.manage` rule already carries `idParam: "systemId"`,
  // but both procs are spelled explicitly here for clarity and to guard the
  // keying with a regression test.
  addSystemToGroup: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Add a system to a group",
      sideEffects: [
        "Adds the membership; the group's followers now hear about the system.",
        "Invalidates the catalog topology cache and broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "You need manage on the system and read access to the group.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The group does not exist or the caller cannot read it." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Add system to group",
      effect: "mutate",
      description: "Add a system to a group by their ids. Find the ids with the catalog read tools first.",
      preview: {
        summary: "Add system \"{input.systemId}\" to group \"{input.groupId}\".",
      },
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "systemId" },
    accessNote: {
      summary:
        "the caller must also be able to READ the target group (NOT_FOUND otherwise), so team-private groups cannot be joined by outsiders.",
    },
  })
    .input(
      z.object({
        groupId: ResourceIdSchema.describe("Id of the group."),
        systemId: ResourceIdSchema.describe("Id of the system."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  removeSystemFromGroup: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Remove a system from a group",
      sideEffects: [
        "Removes the membership; the group's followers stop hearing about the system.",
        "Invalidates the catalog topology cache and broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove system from group",
      effect: "mutate",
      description: "Remove a system from a group by their ids. This only removes the membership; the system and group are kept. Find the ids with the catalog read tools first.",
      preview: {
        summary: "Remove system \"{input.systemId}\" from group \"{input.groupId}\".",
      },
    },
    userType: "authenticated",
    access: [catalogAccess.system.manage],
    instanceAccess: { by: "id", idParam: "systemId" },
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        groupId: ResourceIdSchema.describe("Id of the group."),
        systemId: ResourceIdSchema.describe("Id of the system."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  // ==========================================================================
  // ENVIRONMENT MANAGEMENT
  // Instance-wide catalog primitive: free-form custom fields, M:N with systems.
  // ==========================================================================

  listEnvironments: proc({
    ai: {
      label: "List environments",
      effect: "read",
      callAssistant: true,
      id: "catalog.listEnvironments",
      description:
        "List the environments (for example production or staging) with their ids and names. Pass query (a case-insensitive name substring) and limit to narrow the list. Use this to resolve an environment name to its id before calling {{tool:catalog.setSystemEnvironments}}. The organization's default environment has isDefault true.",
    },
    userType: "public",
    access: [catalogAccess.environment.read],
    // Reads are not team-filtered (shared browse facet: every reader sees every
    // environment; guests only when the Anonymous role holds the read rule);
    // only WRITES are team-scoped. `global: true` is the deliberate
    // "not team-filtered" marker. The FIELDS are handler-scoped (accessNote).
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "environment key/value fields (`metadata`) are returned only to callers who manage any system (and so may attach systems to every environment), hold the global environment-manage rule, or may edit that environment; others get `metadata: null` with `fieldsHidden: true`.",
    },
  })
    .input(CatalogListFilterSchema)
    .output(z.array(EnvironmentSchema)),

  getEnvironment: proc({
    ai: {
      label: "Get environment",
      effect: "read",
      callAssistant: true,
      description:
        "Get one environment by id, including its custom fields when the caller may see them. Find the id with {{tool:catalog.listEnvironments}}.",
    },
    userType: "public",
    access: [catalogAccess.environment.read],
    // Read stays public (see listEnvironments); fields are handler-scoped.
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "environment key/value fields (`metadata`) are returned only to callers who manage any system (and so may attach systems to every environment), hold the global environment-manage rule, or may edit that environment; others get `metadata: null` with `fieldsHidden: true`.",
    },
  })
    .input(EnvironmentIdInputSchema)
    .output(EnvironmentSchema.nullable()),

  createEnvironment: proc({
    docs: {
      summary: "Create an environment such as production or staging",
      sideEffects: [
        "Creates the environment and writes an owning-team grant for the creator's team.",
        "Broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "A new environment has no systems; attach it with `setSystemEnvironments`.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create environment",
      effect: "mutate",
      description: "Create an instance-wide environment (for example production, staging, or dev) that systems can be attached to. Use environments to monitor the same system across deployment stages: a system belongs to many environments and one health-check assignment runs once per environment ; do not create a separate system per environment.",
      preview: {
        summary: "Create environment \"{input.name}\"[ ({input.description})].",
      },
    },
    userType: "authenticated",
    access: [catalogAccess.environment.manage],
    // Create-mode team ownership (mirror of createSystem). `teamId` is added at
    // the input level (not on the shared CreateEnvironmentSchema, so
    // UpdateEnvironmentSchema's `.partial()` stays clean) and destructured out in
    // the handler. `alsoAcceptCreatorOf: ["catalog.system"]` lets a system
    // creator also create environments.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id", alsoAcceptCreatorOf: [catalogResourceTypes.system] },
  })
    .input(CreateEnvironmentSchema.extend({
        teamId: ResourceIdSchema.optional().describe(
          "Id of the team that owns the new environment. Required for callers who hold a team grant instead of the global rule.",
        ),
      }))
    .output(EnvironmentSchema),

  // Per-instance manage: scoped to the target environment's own grant.
  updateEnvironment: proc({
    gitops: { kind: "Environment", idParam: "environmentId" },
    docs: {
      summary: "Change an environment's name, description or metadata",
      sideEffects: [
        "Broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Partial update: only the fields you send change.",
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No environment has this id." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Update environment",
      effect: "mutate",
      description:
        "Rename an environment or change its custom fields. Find the environment id with {{tool:catalog.listEnvironments}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.environment.manage],
    instanceAccess: { by: "id", idParam: "environmentId" },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        environmentId: ResourceIdSchema.describe("Id of the environment to change."),
        data: UpdateEnvironmentSchema,
      }),
    )
    .output(EnvironmentSchema),

  deleteEnvironment: proc({
    gitops: { kind: "Environment", idParam: "environmentId" },
    docs: {
      summary: "Delete an environment and detach it from systems",
      sideEffects: [
        "Deletes the environment; its system memberships are removed with it.",
        "Emits the `catalog.environment.deleted` hook so the log, metric and trace streams clear any reference to it.",
        "Removes the environment's team grants.",
        "Broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete environment",
      effect: "destructive",
      description:
        "Delete an environment and detach it from every system. Find the environment id with {{tool:catalog.listEnvironments}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.environment.manage],
    instanceAccess: { by: "id", idParam: "environmentId" },
    deletes: { resourceType: catalogResourceTypes.environment, idParam: "environmentId" },
  })
    .route({ method: "DELETE" })
    .input(EnvironmentIdInputSchema)
    .output(z.object({ success: z.boolean() })),

  /**
   * Delete several environments in ONE request. The `bulk` mode splits `input.ids`
   * into what the caller may manage and the rest before the handler runs, and
   * every id gets its own result.
   */
  bulkDeleteEnvironments: proc({
    docs: {
      summary: "Delete several environments at once",
      sideEffects: [
        "Each deleted environment has the same effects as `deleteEnvironment`.",
      ],
      notes: [
        "Every id gets a result: `deleted`, `notFound`, `forbidden` (you cannot manage it), `managedInGit` or `error`. One that fails does not stop the others.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete several environments",
      effect: "destructive",
      description:
        "Delete several environments by id in one call. Destructive and cannot be undone; they are taken off every system. Returns one result per id; ids you cannot manage or that are managed in Git are skipped and reported. Find the ids with {{tool:catalog.listEnvironments}}.",
    },
    userType: "authenticated",
    access: [catalogAccess.environment.manage],
    instanceAccess: { by: "bulk", idsParam: "ids" },
    deletes: { resourceType: catalogResourceTypes.environment, resultsKey: "results" },
  })
    .route({ method: "POST" })
    .input(BulkDeleteInputSchema)
    .output(BulkDeleteOutputSchema),

  /**
   * Set or clear the ORGANIZATION's default environment (at most one; see
   * `EnvironmentSchema.isDefault`). Users without their own default get it
   * pre-selected in the app's environment picker.
   */
  setDefaultEnvironment: proc({
    docs: {
      summary: "Choose the instance-wide default environment",
      sideEffects: [
        "Stores the default flag on the environment; it is an org preference, so it can be set on a GitOps-managed environment.",
        "Broadcasts a realtime `catalog.changed` signal.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No environment has this id." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Set default environment",
      effect: "mutate",
      description:
        "Set or clear the organization's default environment: the environment the app's environment picker selects for users who have not chosen their own default. Pass environmentId null to clear it. Find environment ids with {{tool:catalog.listEnvironments}}; the current default has isDefault true.",
    },
    userType: "authenticated",
    access: [catalogAccess.environment.manage],
    // DELIBERATELY global, not team-scoped: the org default affects EVERY
    // user, so a team's editor/owner grant on one environment must not let
    // that team change everyone's default. Only the GLOBAL environment-manage
    // rule authorizes it (`global: true` is enforced against global rules).
    instanceAccess: { by: "global" },
  })
    .input(SetDefaultEnvironmentInputSchema)
    .output(SetDefaultEnvironmentOutputSchema),

  /**
   * Desired-set assignment of a system's environments. Diffs the supplied
   * set against current membership: adds missing links, prunes stale ones
   * (mirrors the GitOps System->environments reconcile).
   */
  setSystemEnvironments: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Replace the set of environments a system belongs to",
      description: "Sets the complete list: environments you leave out are detached, new ones are attached. Authorized by manage on the system, whoever owns the environments.",
      sideEffects: [
        "Adds and removes the system's environment memberships in one transaction.",
        "Health checks that fan out per environment pick up the new set.",
        "Broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Set system environments",
      effect: "mutate",
      description: "Set the exact set of environments a system belongs to (adds missing links and removes ones not listed). Use this to put a system into production/staging/dev so its health-check assignment runs once per environment. Resolve environment ids with {{tool:catalog.listEnvironments}} (create them with {{tool:catalog.createEnvironment}} first).",
      preview: {
        summary: "Set system \"{input.systemId}\" to belong to {input.environmentIds.length} environment(s) (replaces the current set).",
      },
    },
    userType: "authenticated",
    access: [catalogAccess.environment.manage],
    // This is a system-scoped operation (mutating a system's env memberships),
    // not an environment-scoped one: attaching an environment to a system is
    // authorized by MANAGE on the parent SYSTEM (a system creator/manager may
    // attach any environment), independent of who owns the environment.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "manage", idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.describe("Id of the system."),
        environmentIds: z
          .array(ResourceIdSchema)
          .max(500)
          .describe(
            "The complete set of environments the system belongs to; any not listed are detached.",
          ),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Attach and detach single environments, leaving the others as they are. A
   * page that only holds a copy of a system's environments uses this, so it
   * does not undo what somebody else changed in the meantime.
   */
  changeSystemEnvironments: proc({
    gitops: { kind: "System", idParam: "systemId" },
    docs: {
      summary: "Add or remove single environments of a system",
      description: "Attaches `add` and detaches `remove`; the system's other environments stay. Authorized by manage on the system, whoever owns the environments.",
      sideEffects: [
        "Adds and removes the named environment memberships in one transaction.",
        "Health checks that fan out per environment pick up the new set.",
        "Broadcasts a realtime `catalog.changed` signal.",
      ],
      notes: [
        "Refused with FORBIDDEN while the entity is managed by GitOps.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Single additions and removals for the catalog page; agents set the complete list with {{tool:catalog.setSystemEnvironments}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [catalogAccess.environment.manage],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "manage", idParam: "systemId" },
  })
    .input(
      z.object({
        systemId: ResourceIdSchema.describe("Id of the system."),
        add: z.array(ResourceIdSchema).max(500).default([]).describe("Environments to attach."),
        remove: z.array(ResourceIdSchema).max(500).default([]).describe("Environments to detach."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Returns the environments a system currently belongs to (with custom
   * fields). Used by host plugins to render the per-system environment
   * picker. Server-side join — no client-side filtering needed.
   */
  listSystemEnvironments: proc({
    ai: {
      label: "List system environments",
      effect: "read",
      callAssistant: true,
      description:
        "List the environments a system belongs to, with their custom fields when the caller may see them. Find the system id with {{tool:catalog.listSystems}}.",
    },
    userType: "public",
    access: [catalogAccess.environment.read],
    // This is a system-scoped read (a system's env memberships), not an
    // environment-scoped one. Scope by the parent system's read grant,
    // independent of who owns the environment.
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
    accessNote: {
      summary:
        "environment key/value fields (`metadata`) are returned only to callers who manage any system (and so may attach systems to every environment), hold the global environment-manage rule, or may edit that environment; others get `metadata: null` with `fieldsHidden: true`.",
    },
  })
    .input(SystemIdInputSchema)
    .output(z.array(EnvironmentSchema)),

  // ==========================================================================
  // SERVICE INTERFACE (userType: "service" - backend-to-backend only)
  // ==========================================================================

  /**
   * Service-grade read of a system's current environments (id + name +
   * custom fields). Called by the healthcheck plugin at run time to resolve
   * the effective fan-out set. Backend-to-backend only.
   */
  resolveSystemEnvironments: proc({
    docs: {
      summary: "Resolve a system's environments with their custom fields (service only)",
      description: "Backend-to-backend read used by the health-check plugin at run time to compute the effective environment fan-out.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(SystemIdInputSchema)
    .output(z.array(EnvironmentSchema)),

  /**
   * Service-grade resolve of an explicit set of environment ids (the
   * explicit-subset fan-out case). Unknown ids are silently dropped.
   * Backend-to-backend only.
   */
  resolveEnvironments: proc({
    docs: {
      summary: "Resolve a set of environment ids to full environments (service only)",
      description: "Backend-to-backend read for the explicit-subset fan-out case. Unknown ids are silently dropped.",
      notes: [
        "At most 500 ids per call.",
      ],
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ environmentIds: z.array(ResourceIdSchema).max(500) }))
    .output(z.array(EnvironmentSchema)),
};

// Export contract type
export type CatalogContract = typeof catalogContract;

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(CatalogApi);
export const CatalogApi = createClientDefinition({ plugin: pluginMetadata, contract: catalogContract });
