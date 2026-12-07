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
   * Audit event: a personal access token was created or revoked. Carries ids
   * and the display prefix only, never the token or its hash.
   */
  personalAccessTokenChanged: createHook<{
    action: "created" | "revoked";
    tokenId: string;
    userId: string;
    name: string;
    prefix: string;
    expiresAt: string;
  }>("auth.personal-access-token.changed"),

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
