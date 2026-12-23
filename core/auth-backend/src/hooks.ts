import { pluginMetadata } from "@checkstack/auth-common";
import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Hooks INTERNAL to auth-backend. Not exported from the package entry: a
 * cluster-internal signal is not a contract other plugins may subscribe to.
 * The public auth hooks live in `@checkstack/auth-common` (`authGrantHooks`,
 * `authAuditHooks`).
 */
export const authInternalHooks = {
  /**
   * Emitted (broadcast) after an admin changed shared auth settings
   * (strategies, registration toggle, MCP / DCR). Every auth-backend instance
   * re-reads the settings and rebuilds its in-process better-auth instance, so
   * all pods converge.
   */
  authConfigChanged: defineHook({
    plugin: pluginMetadata,
    id: "config.reload-requested",
    version: 1,
    description: "An auth config reload was requested.",
    internal: true,
    payload: z.object({
      /** Process-local id of the emitting instance (it skips its own event). */
      originInstanceId: z.string(),
    }),
  }),
} as const;
