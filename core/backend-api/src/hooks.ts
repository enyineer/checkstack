import type { StaleAfter } from "./staleness";
import { z } from "zod";
import {
  defineHook,
  qualifiedIdSchema,
  type AccessRule,
  type Actor,
  corePlugin,
} from "@checkstack/common";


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
  /**
   * Identifies this event. The bus sets it when the hook is emitted (an emitter
   * leaves it out), and it stays the same for every subscriber and every
   * redelivery: use it as an idempotency key when a listener does something
   * that must not happen twice.
   */
  eventId?: string;
  /**
   * When it happened, as an ISO timestamp. The bus sets it when the hook is
   * emitted; an event that waited in the queue or the outbox keeps it.
   */
  occurredAt?: string;
}

/**
 * Wire schema of an {@link AccessRule}. Hooks travel over the durable event bus,
 * so the payload must be a real, serializable schema rather than an opaque
 * `z.custom`.
 */
const accessRuleWireSchema = z.object({
  id: z.string(),
  resource: z.string(),
  resourceLabel: z.string(),
  // An event that an earlier release queued may carry none. No consumer shows
  // it; it must only not stop the event.
  resourceLabelPlural: z.string().default(""),
  pluginId: z.string(),
  qualifiedId: z.string(),
  level: z.enum(["read", "operate", "manage"]),
  description: z.string(),
  isPublic: z.boolean().optional(),
  teamScopable: z.literal(true).optional(),
}) satisfies z.ZodType<AccessRule>;

/**
 * Payload shared by the generic resource lifecycle hooks: the plugin-qualified
 * resource type and the ids of the affected resources (1..1000 per delivery;
 * `emitResourceLifecycle` splits larger batches).
 */
export const resourceLifecyclePayloadSchema = z.object({
  resourceType: qualifiedIdSchema,
  ids: z.array(z.string().min(1).max(200)).min(1).max(1000),
});

/**
 * Core platform hooks
 */
export const coreHooks = {
  /**
   * Emitted when a plugin registers access rules
   */
  accessRulesRegistered: defineHook({
    plugin: corePlugin,
    id: "access-rules.registered",
    legacyIds: ["core.accessRules.registered"],
    version: 1,
    description: "Plugin access rules were registered.",
    payload: z.object({
      pluginId: z.string(),
      accessRules: z.array(accessRuleWireSchema),
    }),
  }),

  /**
   * Emitted when plugin configuration is updated
   */
  configUpdated: defineHook({
    plugin: corePlugin,
    id: "config.updated",
    version: 1,
    description: "A plugin configuration value was updated.",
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
    plugin: corePlugin,
    id: "user.deleted",
    legacyIds: ["auth.user.deleted"],
    version: 1,
    outbox: true,
    description: "A user was deleted; remove data that references the user.",
    payload: z.object({ userId: z.string() }),
  }),

  /**
   * Emitted after sign-ins were revoked (signed out elsewhere, an account taken
   * over). Every instance then checks the live connections it holds. It names
   * nobody: whoever holds a connection asks the auth service about it again.
   */
  signInsRevoked: defineHook({
    plugin: corePlugin,
    id: "sign-ins.revoked",
    version: 1,
    description: "Sign-ins were revoked; check open connections again.",
    internal: true,
    payload: z.object({}),
  }),

  /**
   * Emitted once after a resource of a team-scopable type was CREATED, from
   * every path that creates one (RPC, bulk, GitOps sync, imports, AI and
   * automation actions). The owner emits it through
   * `emitResourceLifecycle({ event: "created", ... })` AFTER the write
   * committed, never for a rolled-back write.
   *
   * The payload carries ids only, never record data: a listener re-reads the
   * record through the owning plugin's API with its own access, so nothing
   * leaks past authorization and fields can be added later without breaking
   * anyone. `resourceType` is the plugin-qualified type the team grants are
   * keyed on (`catalog.system`); filter on the owner's exported constant
   * (`catalogResourceTypes.system`). Delivery is durable and at least once
   * (a delivery failure is thrown at the emitter, like `deleted`): subscribe in
   * `work-queue` mode and handle every id idempotently.
   */
  resourceCreated: defineHook({
    plugin: corePlugin,
    id: "resource.created",
    version: 1,
    outbox: true,
    description:
      "A resource was created; ids only, re-read it through the owning plugin.",
    payload: resourceLifecyclePayloadSchema,
  }),

  /**
   * Emitted once after a resource of a team-scopable type was UPDATED, from
   * every path that changes one (see {@link coreHooks.resourceCreated}). The
   * optional `changedFields` names the top-level fields that changed when the
   * owner knows them; absent means "unknown, treat everything as changed".
   * Ids only, never record data.
   */
  resourceUpdated: defineHook({
    plugin: corePlugin,
    id: "resource.updated",
    version: 1,
    outbox: true,
    description:
      "A resource was updated; ids (and optionally the changed field names) only.",
    payload: resourceLifecyclePayloadSchema.extend({
      changedFields: z.array(z.string().min(1).max(200)).max(200).optional(),
    }),
  }),

  /**
   * Emitted once after a resource that other plugins reference by id was
   * deleted (a catalog system, group or environment, or any other owned
   * resource), from every path that deletes one. Durable and cluster-wide:
   * subscribe in `work-queue` mode
   * (`onHook({ hook, listener, options: { mode: "work-queue", workerGroup } })`)
   * so the cleanup runs once per cluster and is retried; the subscription is
   * unsubscribed automatically when your plugin is uninstalled.
   *
   * There is no foreign key between plugin schemas, so every plugin that
   * stores a bare id of someone else's resource subscribes and removes the rows
   * that reference it. `resourceType` is the plugin-qualified resource type of
   * the owner (the key its team grants use, e.g. `catalog.system`). A DOMAIN
   * consumer filters on the owner's exported type constant
   * (`catalogResourceTypes.system`). A PLATFORM consumer names no owner: it
   * removes whatever it stores for the id (ids are generated, so they never
   * collide across types). Handle every id idempotently (delivery is
   * at-least-once) and ignore unknown ids. Emitted through
   * `emitResourceLifecycle({ event: "deleted", ... })`.
   */
  resourceDeleted: defineHook({
    plugin: corePlugin,
    id: "resource.deleted",
    version: 1,
    outbox: true,
    description:
      "A resource was deleted; remove data that references it by id.",
    payload: resourceLifecyclePayloadSchema,
  }),

  /**
   * Emitted when a plugin completes initialization (Phase 2). `pluginId` is the
   * plugin's `metadata.pluginId` (not its npm package name).
   */
  pluginInitialized: defineHook({
    plugin: corePlugin,
    id: "plugin.initialized",
    version: 1,
    description: "A plugin completed initialization.",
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
    plugin: corePlugin,
    id: "plugins.settled",
    legacyIds: ["core.plugins.ready"],
    version: 1,
    description: "Every plugin finished its post-init setup on this instance (instance-local).",
    payload: z.object({}),
  }),

  /**
   * Distributed request to deregister a plugin.
   * All instances receive this and should perform local cleanup.
   * Emitted via broadcast mode.
   *
   * Payload:
   * - `packageName`: the npm PACKAGE name of the `plugins` row being
   *   uninstalled (`@acme/widget-backend`). It is NOT the plugin id the
   *   package registered under; each receiver resolves that itself.
   * - `deleteSchema`: unused by listeners (destructive cleanup is
   *   originator-only).
   */
  pluginDeregistrationRequested: defineHook({
    plugin: corePlugin,
    id: "plugin.deregistration-requested",
    version: 1,
    description: "A plugin deregistration was requested; every instance cleans up locally.",
    payload: z.object({ packageName: z.string(), deleteSchema: z.boolean() }),
  }),

  /**
   * INSTANCE-LOCAL: Emitted BEFORE a plugin begins shutdown on THIS instance.
   * Use emitLocal() to emit this hook - it does NOT go through the Queue.
   * Listeners should perform cleanup that depends on cross-plugin services.
   *
   * Payload:
   * - `packageName`: the npm PACKAGE name of the package being removed.
   * - `metadataPluginId`: the `metadata.pluginId` the package's
   *   `BackendPlugin` registered under (`widget`), the key of everything
   *   registered in-process (routers, access rules, schema, settings, ...).
   *   Absent for a package without a backend part (`common`, `frontend`) or
   *   one that never loaded: such a package registered nothing.
   * - `reason`: why the plugin is going away. `upgrade`: another version takes
   *   over in this process right after, so keep everything it owns.
   */
  pluginDeregistering: defineHook({
    plugin: corePlugin,
    id: "plugin.deregistration-started",
    legacyIds: ["core.plugin.deregistering"],
    version: 1,
    description: "A plugin started shutting down on this instance (instance-local).",
    payload: z.object({
      packageName: z.string(),
      metadataPluginId: z.string().optional(),
      reason: z.enum(["uninstall", "upgrade", "disable", "shutdown"]),
    }),
  }),

  /**
   * Emitted AFTER a plugin has been fully removed.
   * Use this for orphan cleanup (e.g., removing access rules from DB).
   * Should be emitted with work-queue mode for DB operations.
   */
  pluginDeregistered: defineHook({
    plugin: corePlugin,
    id: "plugin.deregistered",
    version: 1,
    description: "A plugin was fully removed.",
    payload: z.object({
      /** The deregistered npm PACKAGE name (the `plugins` row key). */
      packageName: z.string(),
      /**
       * The `metadata.pluginId` the package's `BackendPlugin` registered under
       * (`widget`): the id its access rules (`<id>.*`), schema (`plugin_<id>`)
       * and settings are keyed by. Absent for a package without a backend part
       * (`common`, `frontend`) or one that never loaded; orphan cleanup keyed by
       * plugin id must skip it.
       */
      metadataPluginId: z.string().optional(),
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
    plugin: corePlugin,
    id: "platform.shutdown-started",
    legacyIds: ["core.platform.shutdown"],
    version: 1,
    description: "The platform started shutting down.",
    payload: z.object({ reason: z.enum(["signal", "error", "manual"]) }),
  }),

  // ─────────────────────────────────────────────────────────────────────────
  // Plugin Installation (Multi-Instance Coordination)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Distributed request to install/enable a plugin.
   * All instances receive this and should load the plugin into memory.
   * Emitted via broadcast mode.
   *
   * Payload: `packageName` is the npm PACKAGE name of the `plugins` row (not
   * the plugin id the package registers under); `pluginPath` is ignored, each
   * receiver resolves the artifact itself.
   */
  pluginInstallationRequested: defineHook({
    plugin: corePlugin,
    id: "plugin.installation-requested",
    version: 1,
    description: "A plugin installation was requested; every instance loads it.",
    payload: z.object({ packageName: z.string(), pluginPath: z.string() }),
  }),

  /**
   * INSTANCE-LOCAL: Emitted when a plugin is being loaded on THIS instance.
   * Use emitLocal() to emit this hook - it does NOT go through the Queue.
   * `packageName` is the npm PACKAGE name being loaded.
   */
  pluginInstalling: defineHook({
    plugin: corePlugin,
    id: "plugin.installation-started",
    legacyIds: ["core.plugin.installing"],
    version: 1,
    description: "A plugin started loading on this instance (instance-local).",
    payload: z.object({ packageName: z.string() }),
  }),

  /**
   * Emitted AFTER a plugin has been fully installed and loaded.
   * Use this for post-installation tasks (e.g., syncing to DB).
   * Should be emitted with work-queue mode for DB operations.
   */
  pluginInstalled: defineHook({
    plugin: corePlugin,
    id: "plugin.installed",
    description: "A plugin was fully installed and loaded.",
    payload: z.object({
      /** The installed npm PACKAGE name (the `plugins` row key). */
      packageName: z.string(),
      /** The installed version (the `plugins` row's `version`). */
      version: z.string(),
      /**
       * True when the package is a runtime-installed frontend remote
       * (`checkstack.type` `frontend` or `plugin`), now served to browsers.
       */
      hasFrontendRemote: z.boolean().optional(),
    }),
  }),
} as const;

/**
 * Which instances run a hook listener. There is no default: with one instance
 * both modes look the same, and the wrong one breaks with several.
 *
 * - `"broadcast"`: every instance, not retried. For state of this process: a
 *   cache, an open socket.
 * - `"work-queue"`: one instance per event, retried when the listener throws. For
 *   everything that writes to the database or calls another system.
 * - `"instance-local"`: this process only, for hooks emitted with `emitLocal`.
 */
export type HookSubscribeOptions =
  | {
      /**
       * Broadcast mode: All instances receive and process the hook
       */
      mode: "broadcast";
      /**
       * Not allowed in broadcast mode
       */
      workerGroup?: never;
      /**
       * Not allowed in broadcast mode: a failed broadcast listener is not run
       * again.
       */
      maxRetries?: never;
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
       * Unique per subscription of a plugin, also across hooks; a duplicate fails
       * the boot. The name is persisted: renaming it strands waiting events.
       *
       * Automatically namespaced by plugin ID to prevent conflicts.
       *
       * Examples:
       * - 'db-sync' → becomes 'my-plugin.db-sync'
       * - 'email-sender' → becomes 'my-plugin.email-sender'
       */
      workerGroup: string;
      /**
       * How often a failed event is delivered again (after 2, 4, 8, ...
       * seconds). A listener that failed half way sees the event again, so it
       * must be idempotent.
       * @default 3
       */
      maxRetries?: number;
      /**
       * How old an event may be and still be handled, see {@link StaleAfter}.
       * Required, because only the listener knows: use
       * {@link OUTWARD_STALE_AFTER_SECONDS} when it tells somebody or starts
       * something, `"never"` when it cleans up or brings data in line. An older
       * event is skipped and counted on the queue page.
       */
      staleAfterSeconds: StaleAfter;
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
 * Ends one hook subscription. Resolves without waiting for a listener that is
 * still running.
 *
 * A work-queue subscription keeps its place: events that arrive while no pod is
 * subscribed wait for the worker group (up to a week). Pass
 * `deleteGroup: true` when the group will never be used again, and its waiting
 * events are discarded, cluster-wide. The platform does that for a plugin that
 * is uninstalled.
 */
export interface HookUnsubscribe {
  (args?: { deleteGroup?: boolean }): Promise<void>;
}
