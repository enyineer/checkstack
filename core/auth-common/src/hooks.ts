import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";

/**
 * Auth hooks other plugins may subscribe to. Defined in `auth-common` (not
 * `auth-backend`) so a domain plugin can listen without depending on the auth
 * backend; auth itself stays ignorant of who listens (dependencies.md).
 */
export const TeamGrantsChangedSchema = z.object({
  teamIds: z.array(z.string()).min(1),
  objectType: z.string().optional(),
  objectIds: z.array(z.string()),
});

export type TeamGrantsChanged = z.infer<typeof TeamGrantsChangedSchema>;

export const authGrantHooks = {
  /**
   * Emitted after a team's per-resource grants changed (relation tuples): a
   * role set or removed on an object, an owner recorded for a new object, or
   * a team deleted (its every grant dropped). Listeners re-derive what
   * depends on "which objects does a team own / edit / see", e.g. the
   * automation `teams` target (catalog re-evaluates outcome aggregates and
   * waits over it).
   *
   * `objectType` is the qualified resource type (`catalog.system`), absent
   * when the change spans every type (team deleted). `objectIds` lists the
   * affected objects, empty when unknown (team deleted).
   */
  teamGrantsChanged: defineHook({
    plugin: pluginMetadata,
    id: "team-grants.changed",
    version: 1,
    description: "Team grants changed.",
    payload: TeamGrantsChangedSchema,
  }),
  /**
   * A team was deleted. Recorded in the deletion's own transaction, so a
   * listener that removes what it stores for the team always hears of it.
   * `teamGrantsChanged` (without `objectType`) follows for what only
   * re-derives from grants.
   */
  teamDeleted: defineHook({
    plugin: pluginMetadata,
    id: "team.deleted",
    version: 1,
    outbox: true,
    description: "A team was deleted.",
    payload: z.object({ teamId: z.string() }),
  }),
} as const;

/**
 * Audit hooks other plugins may subscribe to (forward to an audit sink).
 * Public contract: the payload carries ids and display data only, never a
 * secret.
 */
export const authAuditHooks = {
  /**
   * A personal access token was created or revoked. Carries ids and the
   * display prefix only, never the token or its hash.
   */
  personalAccessTokenChanged: defineHook({
    plugin: pluginMetadata,
    id: "personal-access-token.changed",
    version: 1,
    description: "A personal access token changed.",
    payload: z.object({
      action: z.enum(["created", "revoked"]),
      tokenId: z.string(),
      userId: z.string(),
      name: z.string(),
      prefix: z.string(),
      expiresAt: z.string(),
    }),
  }),
} as const;
