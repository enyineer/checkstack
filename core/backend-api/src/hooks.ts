import { z } from "zod";
import { defineHook, type AccessRule, type Actor } from "@checkstack/common";

export { defineHook, type DefineHookInput, type Hook } from "@checkstack/common";

/**
 * Envelope metadata that travels alongside every emitted hook payload,
 * independent of the hook's typed payload. Injected centrally at emit time
 * (from the request context, defaulting to the system actor) and delivered to
 * subscribers as the optional second listener argument.
 *
 * The automation engine reads `actor` and exposes it to automations as
 * `trigger.actor`, so a trigger filter can gate on who/what caused the event.
 */
export interface HookEventMeta {
  actor: Actor;
}

/**
 * Core platform hooks
 */
export const coreHooks = {
  /**
   * Emitted when a plugin registers access rules
   */
  accessRulesRegistered: defineHook({
    id: "core.accessRules.registered",
    payload: z.object({
      pluginId: z.string(),
      accessRules: z.array(z.custom<AccessRule>()),
    }),
  }),

  /**
   * Emitted when plugin configuration is updated
   */
  configUpdated: defineHook({
    id: "core.config.updated",
    payload: z.object({
      pluginId: z.string(),
      key: z.string(),
      value: z.unknown(),
    }),
  }),

  /**
   * Emitted when a user is deleted. Subscribe with `env.onUserDeleted`, which
   * runs your cleanup once per cluster inside a transaction on your own
   * schema. The id is the pre-1.0 `auth.user.deleted`, kept byte-identical so
   * queued deliveries survive an upgrade.
   */
  userDeleted: defineHook({
    id: "auth.user.deleted",
    payload: z.object({ userId: z.string() }),
  }),

  /**
   * Emitted when a plugin completes initialization (Phase 2)
   */
  pluginInitialized: defineHook({
    id: "core.plugin.initialized",
    payload: z.object({ pluginId: z.string() }),
  }),

  /**
   * INSTANCE-LOCAL: Emitted once on THIS instance after every plugin's
   * `afterPluginsReady` has completed at boot. Use it for work that needs the
   * whole platform settled (every plugin's own `afterPluginsReady` setup done)
   * but must still finish before the instance reports ready. Emitted via
   * emitLocal(); subscribe with `{ mode: "instance-local" }`. Not emitted for a
   * plugin installed at runtime (nothing is settling then).
   */
  pluginsReady: defineHook({
    id: "core.plugins.ready",
    payload: z.record(z.string(), z.never()),
  }),

  /**
   * Distributed request to deregister a plugin.
   * All instances receive this and should perform local cleanup.
   * Emitted via broadcast mode.
   */
  pluginDeregistrationRequested: defineHook({
    id: "core.plugin.deregistration-requested",
    payload: z.object({ pluginId: z.string(), deleteSchema: z.boolean() }),
  }),

  /**
   * INSTANCE-LOCAL: Emitted BEFORE a plugin begins shutdown on THIS instance.
   * Use emitLocal() to emit this hook - it does NOT go through the Queue.
   * Listeners should perform cleanup that depends on cross-plugin services.
   */
  pluginDeregistering: defineHook({
    id: "core.plugin.deregistering",
    payload: z.object({
      pluginId: z.string(),
      reason: z.enum(["uninstall", "disable", "shutdown"]),
    }),
  }),

  /**
   * Emitted AFTER a plugin has been fully removed.
   * Use this for orphan cleanup (e.g., removing access rules from DB).
   * Should be emitted with work-queue mode for DB operations.
   */
  pluginDeregistered: defineHook({
    id: "core.plugin.deregistered",
    payload: z.object({
      /** The deregistered PACKAGE name. */
      pluginId: z.string(),
      /**
       * True when the package is a runtime-installed frontend remote
       * (`checkstack.type` `frontend` or `plugin`). Read from the shared
       * `plugins` row, so every pod agrees.
       */
      hasFrontendRemote: z.boolean().optional(),
    }),
  }),

  /**
   * Emitted when the platform is shutting down.
   * Gives plugins time to gracefully cleanup resources.
   */
  platformShutdown: defineHook({
    id: "core.platform.shutdown",
    payload: z.object({ reason: z.enum(["signal", "error", "manual"]) }),
  }),

  // ─────────────────────────────────────────────────────────────────────────
  // Plugin Installation (Multi-Instance Coordination)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Distributed request to install/enable a plugin.
   * All instances receive this and should load the plugin into memory.
   * Emitted via broadcast mode.
   */
  pluginInstallationRequested: defineHook({
    id: "core.plugin.installation-requested",
    payload: z.object({ pluginId: z.string(), pluginPath: z.string() }),
  }),

  /**
   * INSTANCE-LOCAL: Emitted when a plugin is being loaded on THIS instance.
   * Use emitLocal() to emit this hook - it does NOT go through the Queue.
   */
  pluginInstalling: defineHook({
    id: "core.plugin.installing",
    payload: z.object({ pluginId: z.string() }),
  }),

  /**
   * Emitted AFTER a plugin has been fully installed and loaded.
   * Use this for post-installation tasks (e.g., syncing to DB).
   * Should be emitted with work-queue mode for DB operations.
   */
  pluginInstalled: defineHook({
    id: "core.plugin.installed",
    payload: z.object({
      /** The installed PACKAGE name. */
      pluginId: z.string(),
      /**
       * True when the package is a runtime-installed frontend remote
       * (`checkstack.type` `frontend` or `plugin`), now served to browsers.
       */
      hasFrontendRemote: z.boolean().optional(),
    }),
  }),
} as const;

/**
 * Hook subscription options using discriminated union for type safety.
 *
 * When mode is 'work-queue', workerGroup is REQUIRED at compile-time.
 * When mode is 'broadcast', workerGroup is not allowed.
 */
export type HookSubscribeOptions =
  | {
      /**
       * Broadcast mode: All instances receive and process the hook
       */
      mode?: "broadcast";
      /**
       * Not allowed in broadcast mode
       */
      workerGroup?: never;
      /**
       * Maximum retry attempts (not used in broadcast mode)
       */
      maxRetries?: number;
    }
  | {
      /**
       * Work-queue mode: Only one instance processes (load-balanced with retry)
       */
      mode: "work-queue";
      /**
       * Worker group identifier. REQUIRED for work-queue mode.
       *
       * Workers with the same group name compete (only one processes the message).
       * Workers with different group names both process the message.
       *
       * Automatically namespaced by plugin ID to prevent conflicts.
       *
       * Examples:
       * - 'db-sync' → becomes 'my-plugin.db-sync'
       * - 'email-sender' → becomes 'my-plugin.email-sender'
       */
      workerGroup: string;
      /**
       * Maximum retry attempts for work-queue mode
       * @default 3
       */
      maxRetries?: number;
    }
  | {
      /**
       * Instance-local mode: Events bypass the Queue and run in-memory only.
       * Use for cleanup hooks that should NOT be distributed across instances.
       * Emitted via emitLocal() instead of emit().
       */
      mode: "instance-local";
      /**
       * Not allowed in instance-local mode
       */
      workerGroup?: never;
      /**
       * Not applicable in instance-local mode
       */
      maxRetries?: never;
    };

/**
 * Handle for unsubscribing from a hook
 */
export interface HookUnsubscribe {
  (): Promise<void>;
}
