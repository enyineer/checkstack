import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

/**
 * "Why can / can't this principal do that?" The shapes of `auth.explainAccess`.
 *
 * Shared by the backend decision, the frontend access checker and the AI tool:
 * one definition for the question and the traced answer.
 */

/** Who the question is about. `guest` is the anonymous caller (no id). */
export const ExplainPrincipalSchema = z.object({
  type: z
    .enum(["user", "application", "guest", "role", "team"])
    .describe(
      "user, application, guest (the anonymous caller), role (what a role grants on its own) or team (what a team's roles on resources grant).",
    ),
  id: ResourceIdSchema.optional().describe(
    "The user, application, role or team id, taken from the matching list tool of the auth plugin. Omit for guest.",
  ),
});
export type ExplainPrincipal = z.infer<typeof ExplainPrincipalSchema>;

/** What the principal is asked to do. Exactly one of the three shapes. */
export const ExplainTargetSchema = z.union([
  z
    .object({
      capabilityId: z
        .string()
        .min(1)
        .max(200)
        .describe(
          "A capability id as listed by the capabilities tool of the auth plugin.",
        ),
    })
    .describe("Can the principal hold this capability?"),
  z
    .object({
      procedure: z
        .string()
        .min(1)
        .max(200)
        .describe(
          "A procedure as <plugin id>.<procedure name> from the contract, for example the incident plugin's resolveIncident written with a dot between the two.",
        ),
      input: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          "The call input, needed to resolve WHICH object a per-resource procedure acts on (for example the incident id).",
        ),
    })
    .describe("Can the principal call this procedure (on this input)?"),
  z
    .object({
      objectType: z
        .string()
        .min(1)
        .max(200)
        .describe("Qualified resource type as <plugin id>.<resource>, for example catalog.system."),
      objectId: ResourceIdSchema.describe(
        "Id of the resource, from the owning plugin's list tool.",
      ),
      action: z
        .enum(["read", "operate", "manage", "share"])
        .describe(
          "read: see it. operate: acknowledge, respond, run. manage: change and delete. share: grant other teams access (owner only).",
        ),
    })
    .describe("Can the principal do this to this object?"),
]);
export type ExplainTarget = z.infer<typeof ExplainTargetSchema>;

/** One reason the principal IS allowed. */
export const ExplainSourceSchema = z.object({
  kind: z
    .enum(["role", "team", "inherited", "public"])
    .describe(
      "role: a global rule from a role. team: the team's role on the object itself. inherited: the team's role on a system the object is attached to. public: the object is globally readable.",
    ),
  label: z
    .string()
    .describe("Short name, for example 'Role Responder' or 'Team Payments'."),
  detail: z.string().describe("One sentence saying exactly what grants it."),
  advanced: z
    .string()
    .optional()
    .describe(
      "Technical detail for admins: the raw access rule ids involved. The summary and detail never contain them.",
    ),
});
export type ExplainSource = z.infer<typeof ExplainSourceSchema>;

/** One reason the principal is NOT allowed (or is narrowed). */
export const ExplainBlockerSchema = z.object({
  kind: z
    .enum(["private", "missing-rule", "no-role", "not-all-systems", "other"])
    .describe(
      "private: the object (or every system it is attached to) is private to its teams. missing-rule: no role grants the global rule. no-role: no team role satisfies the action. not-all-systems: the object needs the role on EVERY attached system.",
    ),
  label: z.string(),
  detail: z.string(),
  advanced: z
    .string()
    .optional()
    .describe(
      "Technical detail for admins: the raw access rule ids involved. The summary and detail never contain them.",
    ),
});
export type ExplainBlocker = z.infer<typeof ExplainBlockerSchema>;

/** The traced answer. */
export const ExplainAccessOutputSchema = z.object({
  allowed: z.boolean(),
  summary: z
    .string()
    .describe("One sentence: allowed or denied, and the deciding reason."),
  sources: z
    .array(ExplainSourceSchema)
    .describe("Every grant that allows it. Empty when denied."),
  blockers: z
    .array(ExplainBlockerSchema)
    .describe("Why it is denied, or what narrows an allow (for example a private marker)."),
  missing: z
    .object({
      cheapestFix: z
        .string()
        .describe("The smallest change that would allow it."),
      options: z
        .array(
          z.object({
            label: z.string(),
            detail: z.string(),
            advanced: z
              .string()
              .optional()
              .describe("Raw rule ids behind this option, for admins."),
          }),
        )
        .describe("Every way to allow it, cheapest first."),
    })
    .optional()
    .describe("Present only when denied."),
});
export type ExplainAccessOutput = z.infer<typeof ExplainAccessOutputSchema>;

export const ExplainAccessInputSchema = z.object({
  principal: ExplainPrincipalSchema,
  target: ExplainTargetSchema,
});
export type ExplainAccessInput = z.infer<typeof ExplainAccessInputSchema>;
