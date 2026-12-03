import { createHook } from "@checkstack/backend-api";

/**
 * Auth hooks for cross-plugin communication
 */
export const authHooks = {
  /**
   * Emitted when a user is deleted.
   * Plugins can subscribe (work-queue mode) to clean up related data.
   */
  userDeleted: createHook<{
    userId: string;
  }>("auth.user.deleted"),

  /**
   * Emitted (broadcast) after an admin changed shared auth settings
   * (strategies, registration toggle, MCP / DCR). Every auth-backend instance
   * re-reads the settings and rebuilds its in-process better-auth instance, so
   * all pods converge. Internal to auth-backend.
   */
  authConfigChanged: createHook<{
    /** Process-local id of the emitting instance (it skips its own event). */
    originInstanceId: string;
  }>("auth.config.reload-requested"),
} as const;
