import { corePluginMetadata } from "@checkstack/common";
import { z } from "zod";
import type {
  AccessRule,
  PluginMetadata,
  ProcedureEmission,
} from "@checkstack/common";

// =============================================================================
// SIGNAL DEFINITION
// =============================================================================

/**
 * A Signal is a typed event that can be broadcast from backend to frontend.
 * The `pluginId` field lets the realtime layer auto-invalidate
 * react-query caches keyed `[[pluginId]]` without per-consumer wiring.
 */
/**
 * The parts of an {@link AccessRule} a signal carries: enough to check it
 * against a principal's granted rule ids, and serializable over the event bus.
 */
export type SignalAccessRule = Pick<
  AccessRule,
  "id" | "resource" | "level" | "pluginId"
>;

export interface Signal<T = unknown> {
  id: string;
  pluginId: string;
  payloadSchema: z.ZodType<T>;
  /**
   * The rule a reader needs to receive this signal on an ANONYMOUS socket.
   * Anonymous sockets get a broadcast only when the signal declares a rule and
   * the Anonymous role holds it; a signal without one never reaches them.
   * Declare the read rule of the data the payload describes (e.g. health
   * check status for a run result). Signed-in sockets are not filtered.
   */
  accessRule?: SignalAccessRule;
  /**
   * Per-resource scoping for cache invalidation, declared through
   * {@link createSignal}'s `scope`. The BACKEND runs it when the signal is
   * sent and puts the id in the wire envelope as `resourceKey`, so the
   * frontend needs no registry of signals: it narrows invalidation to the
   * queries whose key contains that id (plus list queries, whose input names
   * no resource).
   *
   * Return `undefined` to broadcast a plugin-wide refresh for a given payload
   * (e.g. a payload variant that carries no resource id).
   *
   * Stored as a `(payload: unknown) => ...` so `T` never appears in a
   * contravariant position on `Signal<T>` - that would break the covariant
   * `Signal<T>` assignability the `SignalService.broadcast<T>(signal, payload)`
   * overloads rely on. Authors still write a `T`-typed extractor via
   * {@link createSignal}; it is wrapped to parse the wire payload back to `T`.
   */
  resourceKey?: (payload: unknown) => string | undefined;
}

/**
 * Query `meta` key that opts ONE query into whole-plugin invalidation even
 * though its input names a resource (e.g. a list filtered by a parent id that
 * must still refresh when any child resource of the plugin signals). List
 * queries whose input names no resource are refreshed by every signal of their
 * plugin automatically; most code never needs this.
 */
export const SIGNAL_SCOPE_META_KEY = "signalScope" as const;

/** The only value {@link SIGNAL_SCOPE_META_KEY} takes. */
export const PLUGIN_SIGNAL_SCOPE = "plugin" as const;

/** Ready-made `meta` object for the whole-plugin invalidation opt-in. */
export const signalScopeMeta = {
  [SIGNAL_SCOPE_META_KEY]: PLUGIN_SIGNAL_SCOPE,
} as const;

/**
 * How a signal narrows the frontend's cache invalidation. REQUIRED on every
 * signal, so choosing is deliberate and forgetting is a type error rather than
 * a silent plugin-wide refetch:
 *
 * - `{ resourceKey: (payload) => id }`: the signal is about ONE resource.
 *   Only queries whose key contains that id (plus list queries) refresh.
 * - `"plugin"`: the signal is plugin-wide, so every query of the owning
 *   plugin refreshes.
 */
export type SignalScope<T> =
  | "plugin"
  | { resourceKey: (payload: T) => string | undefined };

/**
 * Factory function for creating type-safe signals.
 *
 * The signal id is constructed as `<pluginId>.<id>`
 * so the owning plugin is encoded into the wire format and the frontend
 * can route invalidations to `[[pluginId]]` automatically.
 *
 * @example
 * ```typescript
 * import { pluginMetadata } from "./plugin-metadata";
 *
 * export const NOTIFICATION_RECEIVED = createSignal({
 *   plugin: pluginMetadata,
 *   id: "received", // -> "notification.received"
 *   scope: "plugin",
 *   payloadSchema: z.object({ id: z.string(), title: z.string() }),
 * });
 * ```
 */
export function createSignal<T>(props: {
  /** The plugin that sends the signal (its `pluginMetadata`). */
  plugin: Pick<PluginMetadata, "pluginId">;
  /** The local id, a past-tense verb or `<noun>.<verb>`. */
  id: string;
  payloadSchema: z.ZodType<T>;
  /** How the frontend narrows its cache invalidation. See {@link SignalScope}. */
  scope: SignalScope<T>;
  /** See {@link Signal.accessRule}. Omit to keep the signal off anonymous sockets. */
  accessRule?: SignalAccessRule;
}): Signal<T> {
  const { plugin, id, payloadSchema, scope, accessRule } = props;
  const resourceKey = scope === "plugin" ? undefined : scope.resourceKey;
  return {
    id: `${plugin.pluginId}.${id}`,
    pluginId: plugin.pluginId,
    payloadSchema,
    ...(accessRule
      ? {
          accessRule: {
            id: accessRule.id,
            resource: accessRule.resource,
            level: accessRule.level,
            pluginId: accessRule.pluginId,
          },
        }
      : {}),
    // Bridge the author's T-typed extractor to the stored `unknown`-typed one
    // by parsing the wire payload back to T through the payload schema - no
    // cast, and a malformed payload throws (the sender degrades to plugin-wide).
    ...(resourceKey
      ? {
          resourceKey: (payload: unknown): string | undefined =>
            resourceKey(payloadSchema.parse(payload)),
        }
      : {}),
  };
}

// =============================================================================
// SIGNAL MESSAGE ENVELOPE
// =============================================================================

/**
 * The message envelope sent over WebSocket containing a signal payload.
 *
 * `pluginId` is carried alongside `signalId` so the frontend can route
 * cache invalidations to `[[pluginId]]` without parsing the id.
 */
export interface SignalMessage<T = unknown> {
  signalId: string;
  pluginId: string;
  payload: T;
  timestamp: string;
  /**
   * The id of the ONE resource the signal is about, computed by the sender from
   * the signal's `scope`. Absent for a plugin-wide signal. The frontend scopes
   * its cache invalidation with it, so it needs no registry of signals.
   */
  resourceKey?: string;
  /**
   * The signal's {@link Signal.accessRule}, carried on the internal event bus
   * so every pod can decide whether its anonymous sockets may receive it.
   * Never sent to clients.
   */
  accessRule?: SignalAccessRule;
}

// =============================================================================
// CHANNEL TYPES
// =============================================================================

// =============================================================================
// WEBSOCKET PROTOCOL MESSAGES
// =============================================================================

/**
 * Messages sent from server to client over WebSocket.
 */
export type ServerToClientMessage =
  | { type: "pong" }
  | { type: "connected"; userId: string }
  | {
      type: "signal";
      signalId: string;
      pluginId: string;
      payload: unknown;
      timestamp: string;
      /** See {@link SignalMessage.resourceKey}. */
      resourceKey?: string;
    }
  | { type: "error"; message: string };

// =============================================================================
// SIGNAL SERVICE INTERFACE
// =============================================================================

/**
 * SignalService provides methods to emit signals to connected clients.
 *
 * Signals are pushed via WebSocket to connected frontends in realtime.
 * The service coordinates across backend instances via the EventBus.
 */
export interface SignalService {
  /**
   * Emit a broadcast signal to all connected clients.
   *
   * @example
   * ```typescript
   * await signalService.broadcast({
   *   signal: SYSTEM_STATUS_CHANGED,
   *   payload: { status: "maintenance" },
   * });
   * ```
   */
  broadcast<T>(args: { signal: Signal<T>; payload: T }): Promise<void>;

  /**
   * Emit a signal to a specific user.
   * Only WebSocket connections authenticated as this user will receive it.
   *
   * @example
   * ```typescript
   * await signalService.sendToUser({
   *   signal: NOTIFICATION_RECEIVED,
   *   userId,
   *   payload: { title: "New message" },
   * });
   * ```
   */
  sendToUser<T>(args: {
    signal: Signal<T>;
    userId: string;
    payload: T;
  }): Promise<void>;

  /**
   * Emit a signal to multiple users.
   *
   * @example
   * ```typescript
   * await signalService.sendToUsers({
   *   signal: NOTIFICATION_RECEIVED,
   *   userIds: [user1, user2],
   *   payload: { title: "Alert" },
   * });
   * ```
   */
  sendToUsers<T>(args: {
    signal: Signal<T>;
    userIds: string[];
    payload: T;
  }): Promise<void>;

  /**
   * Emit a signal only to the users of a list who have the required access.
   *
   * - `accessRule`: the rule that guards what the payload says.
   * - `resourceId`: the object the payload is about. ALWAYS pass it when there is
   *   one: the check is then the one the API makes for that object, so a person
   *   who reads it through a team gets the signal, and a private object is not
   *   announced to people who only hold the rule globally. Without it only the
   *   rule held through a role counts, because a team role says nothing about
   *   data that belongs to no object.
   *
   * @example
   * ```typescript
   * await signalService.sendToAuthorizedUsers({
   *   signal: WIDGET_CHANGED,
   *   userIds: watcherIds,
   *   payload: { widgetId },
   *   accessRule: widgetAccess.widget.read,
   *   resourceId: widgetId,
   * });
   * ```
   */
  sendToAuthorizedUsers<T>(args: {
    signal: Signal<T>;
    userIds: string[];
    payload: T;
    accessRule: AccessRule;
    resourceId?: string;
  }): Promise<void>;
}

// =============================================================================
// CORE PLUGIN LIFECYCLE SIGNALS
// =============================================================================

/**
 * Synthetic metadata for framework-level signals that are not owned by any plugin.
 * The "core" pluginId reserves a top-level namespace; no plugin may register itself
 * with that id.
 */
const coreSignalsPluginMetadata: PluginMetadata = corePluginMetadata;

/**
 * Broadcast to all frontends when a plugin's FRONTEND remote has been installed
 * on the backend (a `frontend` package of a bundle, or a single-package
 * `plugin`). Frontends load it as a Module Federation remote by package name.
 * Never sent for backend-only or common packages.
 */
export const PLUGIN_INSTALLED = createSignal({
  plugin: coreSignalsPluginMetadata,
  id: "plugin.installed",
  scope: "plugin",
  payloadSchema: z.object({
    /** npm package name of the frontend remote (resolves `/assets/plugins/<name>/`). */
    packageName: z.string(),
    /**
     * The installed version. The remote is loaded from that version's own
     * URLs, so a page that had an older version open loads the new code.
     */
    version: z.string(),
  }),
});

/**
 * Broadcast to all frontends when a plugin's FRONTEND remote has been
 * deregistered from the backend. Frontends remove the plugin's extensions and
 * routes; the browser maps the package name back to the frontend plugin id it
 * registered when it loaded the remote.
 */
export const PLUGIN_DEREGISTERED = createSignal({
  plugin: coreSignalsPluginMetadata,
  id: "plugin.deregistered",
  scope: "plugin",
  payloadSchema: z.object({
    /** npm package name of the frontend remote that was removed. */
    packageName: z.string(),
  }),
});

// =============================================================================
// PROCEDURE EMISSION
// =============================================================================

/**
 * Declare, in a procedure's `meta.emits`, that a successful call broadcasts
 * `signal` with a payload built from the call. The payload type is checked
 * against the signal; pass the procedure's input and output schemas to type
 * `input` and `output`.
 *
 * @example
 * ```typescript
 * emits: emitsSignal({
 *   signal: ANNOUNCEMENT_UPDATED,
 *   input: DeleteInput,
 *   payload: ({ input }) => ({ announcementId: input.id, action: "deleted" }),
 * })
 * ```
 */
export function emitsSignal<T, I = unknown, O = unknown>(props: {
  signal: Signal<T>;
  /** Only types `payload`'s `input`; never run. */
  input?: z.ZodType<I>;
  /** Only types `payload`'s `output`; never run. */
  output?: z.ZodType<O>;
  payload: (call: { input: I; output: O }) => T;
}): ProcedureEmission {
  const { signal, payload } = props;
  return {
    signal,
    // The framework hands over the validated input and output of the very
    // procedure the author typed `I` and `O` from.
    payload: (call) => payload(call as { input: I; output: O }),
  };
}
