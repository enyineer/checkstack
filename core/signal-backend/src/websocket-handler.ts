import type { Server, ServerWebSocket } from "bun";
import type { Logger } from "@checkstack/backend-api";
import type { HostEventBus } from "@checkstack/backend-api/host";
import type { ServerToClientMessage } from "@checkstack/signal-common";
import { SIGNAL_BROADCAST_HOOK, SIGNAL_USER_HOOK } from "./hooks";
import { shouldRelayToAnonymous } from "./anonymous-relay";

// =============================================================================
// TYPES
// =============================================================================

/**
 * WebSocket connection data attached on upgrade.
 * userId is optional - anonymous users can connect for broadcast signals.
 */
export interface WebSocketData {
  userId?: string;
  createdAt: number;
}

/**
 * Channel names for Bun's native pub/sub.
 */
const CHANNELS = {
  /** Every broadcast, for signed-in sockets. */
  BROADCAST: "signals:broadcast",
  /**
   * Broadcasts the Anonymous role may read, for anonymous sockets only (see
   * `shouldRelayToAnonymous`). Anonymous sockets never join `BROADCAST`.
   */
  ANONYMOUS_BROADCAST: "signals:broadcast:anonymous",
  user: (userId: string) => `signals:user:${userId}`,
};

// =============================================================================
// WEBSOCKET HANDLER
// =============================================================================

/**
 * The owner the relay subscribes under: it is part of the platform host, not a
 * plugin, so it names itself.
 */
const SIGNAL_RELAY_PLUGIN_ID = "signal-backend";

export interface WebSocketHandlerConfig {
  eventBus: Pick<HostEventBus, "subscribe">;
  logger: Logger;
  /**
   * The Anonymous role's effective rule ids (served from the shared platform
   * cache). Without it, anonymous sockets receive no broadcasts at all.
   */
  getAnonymousAccessRules?: () => Promise<string[]>;
}

export interface WebSocketHandler {
  /**
   * Set the Bun server reference after `Bun.serve()` returns.
   * This enables publishing to channels from EventBus subscribers.
   */
  setServer(server: Server<WebSocketData>): void;

  /**
   * WebSocket configuration object to pass to Bun.serve().
   */
  websocket: {
    data: WebSocketData;
    open(ws: ServerWebSocket<WebSocketData>): void | Promise<void>;
    message(
      ws: ServerWebSocket<WebSocketData>,
      message: string | Buffer
    ): void | Promise<void>;
    close(
      ws: ServerWebSocket<WebSocketData>,
      code: number,
      reason: string
    ): void | Promise<void>;
  };
}

/**
 * Create a WebSocket handler for Bun's native WebSocket server.
 *
 * Uses Bun's built-in pub/sub for efficient channel-based routing:
 * - `signals:broadcast` - all clients subscribe (including anonymous)
 * - `signals:user:{userId}` - user-specific messages (authenticated only)
 */
export function createWebSocketHandler(
  config: WebSocketHandlerConfig
): WebSocketHandler {
  const { eventBus, logger, getAnonymousAccessRules } = config;
  let server: Server<WebSocketData> | undefined;
  // Anonymous sockets open on THIS pod. The anonymous-rules lookup is skipped
  // while there are none (the common case), so signed-in traffic costs nothing.
  let anonymousSockets = 0;
  let eventBusInitialized = false;

  const setupEventBusListeners = async () => {
    if (eventBusInitialized || !server) return;
    eventBusInitialized = true;

    logger.debug("Setting up EventBus listeners for signal relay");

    // Subscribe to broadcast signals from EventBus
    await eventBus.subscribe({
      pluginId: SIGNAL_RELAY_PLUGIN_ID,
      hook: SIGNAL_BROADCAST_HOOK,
      listener: async (message) => {
        const payload: ServerToClientMessage = {
          type: "signal",
          signalId: message.signalId,
          pluginId: message.pluginId,
          payload: message.payload,
          timestamp: message.timestamp,
          ...(message.resourceKey === undefined
            ? {}
            : { resourceKey: message.resourceKey }),
        };
        const serialized = JSON.stringify(payload);
        server!.publish(CHANNELS.BROADCAST, serialized);
        if (
          anonymousSockets > 0 &&
          message.accessRule &&
          getAnonymousAccessRules
        ) {
          try {
            const anonymousRules = await getAnonymousAccessRules();
            if (
              shouldRelayToAnonymous({
                accessRule: message.accessRule,
                anonymousRules,
              })
            ) {
              server!.publish(CHANNELS.ANONYMOUS_BROADCAST, serialized);
            }
          } catch (error) {
            // Fail closed: an anonymous visitor misses a live nudge, never
            // receives data the role may not read.
            logger.warn("Could not resolve anonymous rules for a signal", {
              error,
            });
          }
        }
        logger.debug(`Relayed broadcast signal: ${message.signalId}`);
      },
      options: { mode: "broadcast" },
    });

    // Subscribe to user-specific signals from EventBus
    await eventBus.subscribe({
      pluginId: SIGNAL_RELAY_PLUGIN_ID,
      hook: SIGNAL_USER_HOOK,
      listener: async ({ userId, message }) => {
        const payload: ServerToClientMessage = {
          type: "signal",
          signalId: message.signalId,
          pluginId: message.pluginId,
          payload: message.payload,
          timestamp: message.timestamp,
          ...(message.resourceKey === undefined
            ? {}
            : { resourceKey: message.resourceKey }),
        };
        server!.publish(CHANNELS.user(userId), JSON.stringify(payload));
        logger.debug(`Relayed signal ${message.signalId} to user ${userId}`);
      },
      options: { mode: "broadcast" },
    });

    logger.info("✅ Signal WebSocket relay initialized");
  };

  return {
    setServer: (s: Server<WebSocketData>) => {
      server = s;
      void setupEventBusListeners();
    },

    websocket: {
      // Type template for ws.data (used by TypeScript)
      data: {} as WebSocketData,

      open(ws: ServerWebSocket<WebSocketData>) {
        const { userId } = ws.data;
        logger.debug(
          `WebSocket opened${userId ? ` for user ${userId}` : " (anonymous)"}`
        );

        if (userId) {
          // Signed-in: every broadcast plus their private channel.
          ws.subscribe(CHANNELS.BROADCAST);
          ws.subscribe(CHANNELS.user(userId));
        } else {
          // Anonymous: only broadcasts the Anonymous role may read.
          ws.subscribe(CHANNELS.ANONYMOUS_BROADCAST);
          anonymousSockets += 1;
        }

        // Send connected confirmation
        const msg: ServerToClientMessage = {
          type: "connected",
          userId: userId ?? "anonymous",
        };
        ws.send(JSON.stringify(msg));
      },

      message(ws: ServerWebSocket<WebSocketData>, message: string | Buffer) {
        try {
          const data = JSON.parse(message.toString());
          if (data.type === "ping") {
            const pong: ServerToClientMessage = { type: "pong" };
            ws.send(JSON.stringify(pong));
          }
        } catch (error) {
          logger.warn("Invalid WebSocket message received", { error });
        }
      },

      close(ws: ServerWebSocket<WebSocketData>, code: number, reason: string) {
        const { userId } = ws.data;
        logger.debug(
          `WebSocket closed${userId ? ` for user ${userId}` : " (anonymous)"}`,
          { code, reason }
        );
        if (!userId) anonymousSockets = Math.max(0, anonymousSockets - 1);
        // Bun automatically unsubscribes from all channels on close
      },
    },
  };
}
