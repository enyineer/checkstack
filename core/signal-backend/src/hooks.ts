import { defineHook } from "@checkstack/backend-api";
import type { SignalMessage } from "@checkstack/signal-common";
import { z } from "zod";

/** Schema of a {@link SignalMessage}; the payload is whatever the signal carries. */
const signalMessageSchema = z.custom<SignalMessage>(
  (value) => typeof value === "object" && value !== null,
);

/**
 * Internal hook for broadcasting signals across backend instances.
 * All instances subscribe in broadcast mode to push to their local WebSocket clients.
 */
export const SIGNAL_BROADCAST_HOOK = defineHook({
  plugin: { pluginId: "signal" },
  id: "broadcast.requested",
  legacyIds: ["signal.internal.broadcast"],
  version: 1,
  description: "A realtime broadcast was requested; every pod fans it out.",
  internal: true,
  payload: signalMessageSchema,
});

/**
 * Internal hook for user-specific signals across backend instances.
 * All instances subscribe in broadcast mode to push to the user's WebSocket connections.
 */
export const SIGNAL_USER_HOOK = defineHook({
  plugin: { pluginId: "signal" },
  id: "user-signal.requested",
  legacyIds: ["signal.internal.user"],
  version: 1,
  description: "A realtime per-user signal was requested; every pod fans it out.",
  internal: true,
  payload: z.object({ userId: z.string(), message: signalMessageSchema }),
});
