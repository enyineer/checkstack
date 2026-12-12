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
    id: "auth.team-grants.changed",
    payload: TeamGrantsChangedSchema,
  }),
} as const;
