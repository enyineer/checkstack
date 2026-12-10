import type { AccessRule, Actor } from "@checkstack/common";

/**
 * Hook definition for type-safe event emission and subscription
 */
export interface Hook<T = unknown> {
  id: string;
  _type?: T; // Phantom type for TypeScript inference
}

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
 * Create a typed hook
 */
export function createHook<T>(id: string): Hook<T> {
  return { id } as Hook<T>;
}

/**
 * Core platform hooks
 */
export const coreHooks = {
  /**
   * Emitted when a plugin registers access rules
   */
  accessRulesRegistered: createHook<{
    pluginId: string;
    accessRules: AccessRule[];
  }>("core.accessRules.registered"),

  /**
   * Emitted when plugin configuration is updated
   */
  configUpdated: createHook<{
    pluginId: string;
    key: string;
    value: unknown;
  }>("core.config.updated"),

  /**
   * Emitted when a user is deleted. Subscribe with `env.onUserDeleted`, which
   * runs your cleanup once per cluster inside a transaction on your own
   * schema. The id is the pre-1.0 `auth.user.deleted`, kept byte-identical so
   * queued deliveries survive an upgrade.
   */
  userDeleted: createHook<{
    userId: string;
  }>("auth.user.deleted"),

  /**
   * Emitted when a plugin completes initialization (Phase 2)
   */
  pluginInitialized: createHook<{
    pluginId: string;
  }>("core.plugin.initialized"),

  /**
   * INSTANCE-LOCAL: Emitted once on THIS instance after every plugin's
   * `afterPluginsReady` has completed at boot. Use it for work that needs the
   * whole platform settled (every plugin's own `afterPluginsReady` setup done)
   * but must still finish before the instance reports ready. Emitted via
   * emitLocal(); subscribe with `{ mode: "instance-local" }`. Not emitted for a
   * plugin installed at runtime (nothing is settling then).
   */
  pluginsReady: createHook<Record<string, never>>("core.plugins.ready"),

  /**
   * Distributed request to deregister a plugin.
   * All instances receive this and should perform local cleanup.
   * Emitted via broadcast mode.
   */
  pluginDeregistrationRequested: createHook<{
    pluginId: string;
    deleteSchema: boolean;
  }>("core.plugin.deregistration-requested"),

  /**
   * INSTANCE-LOCAL: Emitted BEFORE a plugin begins shutdown on THIS instance.
   * Use emitLocal() to emit this hook - it does NOT go through the Queue.
   * Listeners should perform cleanup that depends on cross-plugin services.
   */
  pluginDeregistering: createHook<{
    pluginId: string;
    reason: "uninstall" | "disable" | "shutdown";
  }>("core.plugin.deregistering"),

  /**
   * Emitted AFTER a plugin has been fully removed.
   * Use this for orphan cleanup (e.g., removing access rules from DB).
   * Should be emitted with work-queue mode for DB operations.
   */
  pluginDeregistered: createHook<{
    pluginId: string;
  }>("core.plugin.deregistered"),

  /**
   * Emitted when the platform is shutting down.
   * Gives plugins time to gracefully cleanup resources.
   */
  platformShutdown: createHook<{
    reason: "signal" | "error" | "manual";
  }>("core.platform.shutdown"),

  // ─────────────────────────────────────────────────────────────────────────
  // Plugin Installation (Multi-Instance Coordination)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Distributed request to install/enable a plugin.
   * All instances receive this and should load the plugin into memory.
   * Emitted via broadcast mode.
   */
  pluginInstallationRequested: createHook<{
    pluginId: string;
    pluginPath: string;
  }>("core.plugin.installation-requested"),

  /**
   * INSTANCE-LOCAL: Emitted when a plugin is being loaded on THIS instance.
   * Use emitLocal() to emit this hook - it does NOT go through the Queue.
   */
  pluginInstalling: createHook<{
    pluginId: string;
  }>("core.plugin.installing"),

  /**
   * Emitted AFTER a plugin has been fully installed and loaded.
   * Use this for post-installation tasks (e.g., syncing to DB).
   * Should be emitted with work-queue mode for DB operations.
   */
  pluginInstalled: createHook<{
    pluginId: string;
  }>("core.plugin.installed"),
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
