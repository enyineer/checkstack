import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Auth hooks for cross-plugin communication
 */
export const authHooks = {
  /**
   * Audit event: a personal access token was created or revoked. Carries ids
   * and the display prefix only, never the token or its hash.
   */
  personalAccessTokenChanged: defineHook({
    id: "auth.personal-access-token.changed",
    payload: z.object({
      action: z.enum(["created", "revoked"]),
      tokenId: z.string(),
      userId: z.string(),
      name: z.string(),
      prefix: z.string(),
      expiresAt: z.string(),
    }),
  }),

  /**
   * Emitted (broadcast) after an admin changed shared auth settings
   * (strategies, registration toggle, MCP / DCR). Every auth-backend instance
   * re-reads the settings and rebuilds its in-process better-auth instance, so
   * all pods converge. Internal to auth-backend.
   */
  authConfigChanged: defineHook({
    id: "auth.config.reload-requested",
    payload: z.object({
      /** Process-local id of the emitting instance (it skips its own event). */
      originInstanceId: z.string(),
    }),
  }),
} as const;
