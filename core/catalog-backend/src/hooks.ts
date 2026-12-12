import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Catalog cross-plugin hooks.
 *
 * The `catalog.system.created` / `.updated` / `.deleted` +
 * `catalog.group.created` / `.deleted` hooks were removed in Phase 4
 * (§10.4): catalog systems + groups are now the reactive `catalog-system`
 * / `catalog-group` entities, whose change derivers fire the matching
 * `catalog.created` / `.updated` / `.deleted` trigger events through
 * Stage-1 routing, and cross-plugin cleanup reactors subscribe to the
 * `catalog-system` tombstone via `onEntityChanged`. No cross-plugin hook
 * remains for systems and groups. Environments are not reactive entities,
 * so their removal is the one hook this object carries.
 */
export const catalogHooks = {
  /**
   * Emitted after an environment is deleted (the admin API and GitOps).
   * Plugins that store a bare environment id (the log, metric and trace
   * streams) subscribe in work-queue mode to clear the dangling reference.
   */
  environmentDeleted: defineHook({
    id: "catalog.environment.removed",
    payload: z.object({ environmentId: z.string() }),
  }),
} as const;
