import { z } from "zod";
import { ResourceIdSchema, requiredMessage } from "@checkstack/common";
import { linkUrlSchema } from "@checkstack/catalog-common";

/**
 * Incident status enum values.
 * Represents the lifecycle stages of an incident.
 */
export const INCIDENT_STATUSES = [
  "investigating",
  "identified",
  "fixing",
  "monitoring",
  "resolved",
] as const;
export const IncidentStatusEnum = z.enum(INCIDENT_STATUSES);
export type IncidentStatus = z.infer<typeof IncidentStatusEnum>;

/**
 * Incident severity enum values.
 * Represents the impact level of an incident.
 */
export const INCIDENT_SEVERITIES = ["minor", "major", "critical"] as const;
export const IncidentSeverityEnum = z.enum(INCIDENT_SEVERITIES);
export type IncidentSeverity = z.infer<typeof IncidentSeverityEnum>;

/**
 * Optional health status an incident forces onto its affected systems while the
 * incident is active (not resolved). It is a DELIBERATE user choice, independent
 * of the incident's `severity` - the operator picks how the components should
 * read on every health surface, not a value derived from impact ranking.
 *
 * Deliberately a subset of the health-check status vocabulary
 * (`healthy | degraded | unhealthy`): forcing a system to `healthy` via an
 * incident makes no sense, so only the two "problem" states are offered. The
 * override folds into the system's health via worst-wins alongside the
 * automated checks (see `@checkstack/healthcheck-backend`), so a check reporting
 * something worse always wins.
 */
export const IncidentHealthOverrideEnum = z.enum(["degraded", "unhealthy"]);
export type IncidentHealthOverride = z.infer<typeof IncidentHealthOverrideEnum>;

/**
 * Audience for an incident update or link.
 *
 * - `public`: visible to everyone, including anonymous visitors and the public
 *   status page.
 * - `logged_in`: visible only to authenticated users (hidden from anonymous
 *   reads and the public status-page projection).
 * - `internal`: an operator-only note, visible only to incident managers.
 *
 * Filtering is enforced SERVER-SIDE on the read path (never CSS) - a hidden
 * item never ships in the payload.
 */
export const IncidentVisibilityEnum = z.enum([
  "public",
  "logged_in",
  "internal",
]);
export type IncidentVisibility = z.infer<typeof IncidentVisibilityEnum>;

/**
 * Core incident entity schema
 */
export const IncidentSchema = z.object({
  id: z.string(),
  /**
   * Per-instance sequence number, assigned at creation (existing incidents
   * were numbered in creation order). Shown as {@link reference}.
   */
  number: z.number().int().positive(),
  /** Human reference, `INC-<number>`; accepted by `incident.get` and search. */
  reference: z.string(),
  title: z.string(),
  description: z.string().optional(),
  status: IncidentStatusEnum,
  severity: IncidentSeverityEnum,
  suppressNotifications: z.boolean(),
  /**
   * Optional health status forced onto the incident's affected systems while it
   * is active. `null` (the default) means the incident does not touch derived
   * system health. See {@link IncidentHealthOverrideEnum}.
   */
  healthOverride: IncidentHealthOverrideEnum.nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  /** When the incident was resolved; absent or `null` while it is open. */
  resolvedAt: z.date().nullable().optional(),
});
export type Incident = z.infer<typeof IncidentSchema>;

/**
 * Incident with related systems
 */
export const IncidentWithSystemsSchema = IncidentSchema.extend({
  systemIds: z.array(z.string()),
});
export type IncidentWithSystems = z.infer<typeof IncidentWithSystemsSchema>;

/**
 * A prior version of an incident update, archived when the update is edited in
 * place. Captures every field an edit can change PLUS the published time
 * (`createdAt`) that version carried, so the timeline can show a GitHub-style
 * "history of edits". Timestamps are ISO strings because the array is persisted
 * as a `jsonb` column and round-trips through JSON.
 *
 * This is MANAGER-FACING detail: a prior version may have been `internal` before
 * being made `public`, so the read path only attaches `editHistory` for the
 * manager audience (see `incident-backend/read-visibility`). Never ship it to a
 * public / logged-in reader, or prior internal content would leak.
 */
export const IncidentUpdateEditSnapshotSchema = z.object({
  message: z.string(),
  statusChange: IncidentStatusEnum.optional(),
  visibility: IncidentVisibilityEnum,
  /** The published time this version carried before the edit (ISO string). */
  createdAt: z.string(),
  /** When this version was superseded, i.e. the edit timestamp (ISO string). */
  editedAt: z.string(),
});
export type IncidentUpdateEditSnapshot = z.infer<
  typeof IncidentUpdateEditSnapshotSchema
>;

/**
 * Incident update schema - status updates posted to an incident
 */
export const IncidentUpdateSchema = z.object({
  id: ResourceIdSchema,
  incidentId: ResourceIdSchema,
  message: z.string(),
  statusChange: IncidentStatusEnum.optional(),
  /** Audience for this update; see {@link IncidentVisibilityEnum}. */
  visibility: IncidentVisibilityEnum,
  createdAt: z.date(),
  /** Set when the update was edited in place. `null`/absent = never edited. */
  editedAt: z.date().nullable().optional(),
  /**
   * Prior versions of this update, oldest first. Present ONLY for the manager
   * audience (stripped on public / logged-in reads to avoid leaking prior
   * internal content). Absent/empty means no edit history to show.
   */
  editHistory: z.array(IncidentUpdateEditSnapshotSchema).optional(),
  /**
   * Who wrote the update. Present ONLY for the manager audience and on the
   * caller's own updates.
   */
  createdBy: z.string().optional(),
  createdByName: z.string().optional(),
});
export type IncidentUpdate = z.infer<typeof IncidentUpdateSchema>;

/**
 * Free-form link attached to an incident (e.g. Jira ticket, runbook).
 */
export const IncidentLinkSchema = z.object({
  id: z.string(),
  incidentId: z.string(),
  label: z.string().nullable(),
  url: z.string(),
  /** Audience for this link; see {@link IncidentVisibilityEnum}. */
  visibility: IncidentVisibilityEnum,
  createdAt: z.date(),
});
export type IncidentLink = z.infer<typeof IncidentLinkSchema>;

export const AddIncidentLinkInputSchema = z.object({
  incidentId: ResourceIdSchema,
  label: z.string().max(120).optional(),
  url: linkUrlSchema,
  // Optional at the boundary; the service defaults an omitted value to "public".
  visibility: IncidentVisibilityEnum.optional(),
});
export type AddIncidentLinkInput = z.infer<typeof AddIncidentLinkInputSchema>;

/**
 * Edit an existing link in place. Scoped by `incidentId` in the handler
 * (anti-spoof, mirrors removeLink). Only the provided fields change; omitting a
 * field leaves it unchanged.
 */
export const UpdateIncidentLinkInputSchema = z.object({
  id: ResourceIdSchema,
  incidentId: ResourceIdSchema,
  /** `null` removes the label; omit it to keep it. */
  label: z.string().max(120).nullable().optional(),
  url: linkUrlSchema.optional(),
  visibility: IncidentVisibilityEnum.optional(),
});
export type UpdateIncidentLinkInput = z.infer<
  typeof UpdateIncidentLinkInputSchema
>;

/**
 * Full incident detail with systems, updates, and links
 */
export const IncidentDetailSchema = IncidentWithSystemsSchema.extend({
  updates: z.array(IncidentUpdateSchema),
  links: z.array(IncidentLinkSchema),
});
export type IncidentDetail = z.infer<typeof IncidentDetailSchema>;

// Input schemas for mutations
export const CreateIncidentInputSchema = z.object({
  title: z.string().min(1, requiredMessage({ field: "title" })).max(200),
  description: z.string().max(10_000).optional(),
  severity: IncidentSeverityEnum,
  suppressNotifications: z.boolean().optional().default(false),
  /**
   * Optional health status to force onto the affected systems while the incident
   * is active. Omit or pass `null` to leave derived system health untouched.
   */
  healthOverride: IncidentHealthOverrideEnum.nullable().optional(),
  systemIds: z
      .array(ResourceIdSchema)
      .min(1, requiredMessage({ field: "at least one system", verb: "choose" }))
      .max(200),
  initialMessage: z
    .string()
    .max(10_000)
    .optional()
    .describe("Optional initial status update message"),
  /**
   * Optional owning-team id. When supplied by an authenticated team member, the
   * autoAuthMiddleware create-mode writes a team-scoped ownership grant for the
   * newly created incident. Omitting it (or calling with global-manage) creates
   * the incident without team scoping, exactly as before. Never written to the
   * incident row — the router handler ignores this field before delegating to
   * the service.
   */
  teamId: ResourceIdSchema.optional(),
  /**
   * Problems this incident is opened from. Each is linked to the new incident
   * (both pages show the link to readers of the other side), and an INTERNAL
   * update plus an internal link name the problems; nothing about them goes
   * into the public title, description or first update. The caller must be
   * able to read every problem, or nothing is created.
   */
  fromProblemIds: z
    .array(ResourceIdSchema)
    .max(20)
    .optional()
    .describe(
      "Problem ids (from the problems read tools) the incident is opened from. They are linked to the incident and listed in an internal update; keep the title and messages system-level.",
    ),
});
export type CreateIncidentInput = z.infer<typeof CreateIncidentInputSchema>;

/** Link existing problems to an incident. */
export const LinkIncidentProblemsInputSchema = z.object({
  incidentId: ResourceIdSchema,
  problemIds: z
    .array(ResourceIdSchema)
    .min(1, requiredMessage({ field: "at least one problem", verb: "choose" }))
    .max(20)
    .describe("Problem ids to link (from the problems read tools)."),
});

/** Remove the link between an incident and one problem. */
export const UnlinkIncidentProblemInputSchema = z.object({
  incidentId: ResourceIdSchema,
  problemId: ResourceIdSchema,
});

export const UpdateIncidentInputSchema = z.object({
  id: ResourceIdSchema,
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(10_000).nullable().optional(),
  severity: IncidentSeverityEnum.optional(),
  suppressNotifications: z.boolean().optional(),
  /**
   * Set to a status to force it, or `null` to clear a previously-set override.
   * Omit to leave the current override unchanged (same nullable-optional
   * clearing semantics as `description`).
   */
  healthOverride: IncidentHealthOverrideEnum.nullable().optional(),
  systemIds: z.array(ResourceIdSchema).min(1).max(200).optional(),
});
export type UpdateIncidentInput = z.infer<typeof UpdateIncidentInputSchema>;

export const AddIncidentUpdateInputSchema = z.object({
  incidentId: ResourceIdSchema,
  message: z.string().min(1, requiredMessage({ field: "message" })).max(10_000),
  statusChange: IncidentStatusEnum.optional(),
  // Optional at the boundary; the service defaults an omitted value to "public".
  visibility: IncidentVisibilityEnum.optional(),
});
export type AddIncidentUpdateInput = z.infer<
  typeof AddIncidentUpdateInputSchema
>;

/**
 * Edit a published update in place. Only the provided fields change; a
 * `statusChange` edit on the LATEST update (or a `createdAt` re-time that
 * changes which update is latest) re-derives the incident's status
 * (handled server-side). Sets `editedAt` and archives the prior version into
 * `editHistory` when any field actually changes, so the timeline can mark it
 * "edited" and offer a history disclosure.
 */
export const EditIncidentUpdateInputSchema = z.object({
  id: ResourceIdSchema,
  incidentId: ResourceIdSchema,
  message: z.string().min(1, requiredMessage({ field: "message" })).max(10_000).optional(),
  /** `null` removes the update's status change; omit it to keep it. */
  statusChange: IncidentStatusEnum.nullable().optional(),
  visibility: IncidentVisibilityEnum.optional(),
  /**
   * Optional new published time for the update. Omit to leave it unchanged.
   * Re-timing an update re-derives the incident status (ordering by time), so
   * the header still follows the latest status-bearing update.
   */
  createdAt: z.date().optional(),
});
export type EditIncidentUpdateInput = z.infer<
  typeof EditIncidentUpdateInputSchema
>;

/** Delete a published update. Scoped by `incidentId` in the handler. */
export const DeleteIncidentUpdateInputSchema = z.object({
  id: ResourceIdSchema,
  incidentId: ResourceIdSchema,
});

/**
 * Per-id outcome of a bulk incident action (mass delete / mass resolve).
 *
 * - `deleted` / `resolved`: the action succeeded for this incident.
 * - `alreadyResolved`: it was already resolved; nothing was written and nobody
 *   was notified.
 * - `notFound`: no incident with this id exists (or it vanished mid-batch).
 * - `forbidden`: the caller cannot MANAGE this incident (filtered out by the
 *   `bulk` instance-access mode before the handler ran).
 * - `error`: the per-id operation threw; the batch continued past it.
 */
export const BulkIncidentActionStatusEnum = z.enum([
  "deleted",
  "resolved",
  "alreadyResolved",
  "notFound",
  "forbidden",
  "error",
]);

export const BulkIncidentActionResultSchema = z.object({
  id: z.string(),
  status: BulkIncidentActionStatusEnum,
});
export type BulkIncidentActionResult = z.infer<
  typeof BulkIncidentActionResultSchema
>;

/** Input for a bulk incident action: a non-empty set of incident ids. */
export const BulkIncidentIdsInputSchema = z.object({
  ids: z.array(ResourceIdSchema).min(1, requiredMessage({ field: "at least one incident", verb: "choose" })).max(200),
});

/** Input for bulk resolve: incident ids plus an optional shared message. */
export const BulkResolveIncidentsInputSchema = z.object({
  ids: z.array(ResourceIdSchema).min(1, requiredMessage({ field: "at least one incident", verb: "choose" })).max(200),
  message: z.string().max(10_000).optional(),
});
