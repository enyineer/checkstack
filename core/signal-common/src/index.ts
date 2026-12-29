import { declaringPluginId } from "@checkstack/common";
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
   * the Anonymous role holds it; a signal without one never reaches them. They
   * get it without payload and resource id, and refetch through the API.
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
  const pluginId = declaringPluginId({
    plugin,
    what: "createSignal",
    args: { id, payloadSchema, scope },
  });
  const resourceKey = scope === "plugin" ? undefined : scope.resourceKey;
  return {
    id: `${pluginId}.${id}`,
    pluginId,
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
      /**
       * Absent for a visitor who is not signed in: the message then only says
       * that something of the plugin changed.
       */
      payload?: unknown;
      timestamp: string;
      /** See {@link SignalMessage.resourceKey}. Absent like the payload. */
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
   *   payload: { systemId, previousStatus: "healthy", newStatus: "unhealthy" },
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
   *   payload: { id, title: "New message", body: "Hello", importance: "info" },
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
   *   userIds: [userId, user.id],
   *   payload: { id, title: "Alert", body: "The API is down", importance: "critical" },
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
   * const STATION_CHANGED = createSignal({
   *   plugin: pluginMetadata,
   *   id: "station.changed",
   *   scope: "plugin",
   *   payloadSchema: z.object({ stationId: z.string() }),
   * });
   *
   * await signalService.sendToAuthorizedUsers({
   *   signal: STATION_CHANGED,
   *   userIds: [userId, user.id],
   *   payload: { stationId: id },
   *   accessRule: stationAccess.rules.read,
   *   resourceId: id,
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
 *   input: z.object({ id: z.string() }),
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
