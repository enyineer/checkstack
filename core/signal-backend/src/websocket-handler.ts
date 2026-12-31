import type { Server, ServerWebSocket } from "bun";
import type { Logger } from "@checkstack/common";
import { coreHooks } from "@checkstack/backend-api";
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
  /**
   * The request that opened the socket, for a signed-in user: its credentials
   * are checked again while the socket is open.
   */
  request?: Request;
}

/** How often the sign-in behind every open socket is checked again. */
const RECHECK_INTERVAL_MS = 2 * 60_000;
/** Sign-ins checked at the same time. */
const RECHECK_CONCURRENCY = 10;
/** "Policy violation": the client connects again, as whoever it is now. */
const CLOSE_SIGNED_OUT = 1008;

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
  /**
   * The user a request is signed in as now. A socket whose request no longer
   * belongs to its user is closed. Without it, sockets are not checked again.
   */
  resolveUserId?: (request: Request) => Promise<string | undefined>;
}

export interface WebSocketHandler {
  /**
   * Set the Bun server reference after `Bun.serve()` returns.
   * This enables publishing to channels from EventBus subscribers.
   */
  setServer(server: Server<WebSocketData>): void;

  /** Check the sign-in of every open socket now. */
  recheckSignIns(): Promise<void>;

  /** Stop the repeated check (shutdown). */
  stop(): void;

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
 * - `signals:broadcast` - every signed-in client
 * - `signals:broadcast:anonymous` - everyone else, without any content
 * - `signals:user:{userId}` - user-specific messages (authenticated only)
 */
export function createWebSocketHandler(
  config: WebSocketHandlerConfig
): WebSocketHandler {
  const { eventBus, logger, getAnonymousAccessRules, resolveUserId } = config;
  let server: Server<WebSocketData> | undefined;
  // Anonymous sockets open on THIS pod. The anonymous-rules lookup is skipped
  // while there are none (the common case), so signed-in traffic costs nothing.
  let anonymousSockets = 0;
  let eventBusInitialized = false;
  // Signed-in sockets open on THIS pod.
  const signedInSockets = new Set<ServerWebSocket<WebSocketData>>();
  let recheckTimer: ReturnType<typeof setInterval> | undefined;
  let rechecking: Promise<void> | undefined;
  let recheckAgain = false;

  const recheckSocket = async (
    ws: ServerWebSocket<WebSocketData>,
  ): Promise<void> => {
    const { userId, request } = ws.data;
    if (!request || !resolveUserId) return;
    try {
      if ((await resolveUserId(request)) === userId) return;
    } catch (error) {
      // Nobody could answer. That does not sign everyone out.
      logger.debug("Could not check the sign-in of a WebSocket", { error });
      return;
    }
    ws.close(CLOSE_SIGNED_OUT, "Signed out");
  };

  /** One pass at a time; revocations during one lead to a single further pass. */
  const recheckSignIns = (): Promise<void> => {
    if (rechecking) {
      recheckAgain = true;
      return rechecking;
    }
    rechecking = (async () => {
      do {
        recheckAgain = false;
        const queue = [...signedInSockets];
        await Promise.all(
          Array.from({ length: RECHECK_CONCURRENCY }, async () => {
            for (let ws = queue.pop(); ws; ws = queue.pop()) {
              await recheckSocket(ws);
            }
          }),
        );
      } while (recheckAgain);
    })().finally(() => {
      rechecking = undefined;
    });
    return rechecking;
  };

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
              // Only that something changed. The role's rule says nothing about
              // the ONE object the payload names, which a team may keep
              // private: the page asks the API, which checks that.
              const nudge: ServerToClientMessage = {
                type: "signal",
                signalId: message.signalId,
                pluginId: message.pluginId,
                timestamp: message.timestamp,
              };
              server!.publish(
                CHANNELS.ANONYMOUS_BROADCAST,
                JSON.stringify(nudge),
              );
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

    if (resolveUserId) {
      await eventBus.subscribe({
        pluginId: SIGNAL_RELAY_PLUGIN_ID,
        hook: coreHooks.signInsRevoked,
        listener: recheckSignIns,
        options: { mode: "broadcast" },
      });
      // For what announces nothing: an expired session, a deleted account.
      recheckTimer = setInterval(
        () => void recheckSignIns(),
        RECHECK_INTERVAL_MS,
      );
      recheckTimer.unref?.();
    }

    logger.info("✅ Signal WebSocket relay initialized");
  };

  return {
    setServer: (s: Server<WebSocketData>) => {
      server = s;
      void setupEventBusListeners();
    },

    recheckSignIns,

    stop: () => clearInterval(recheckTimer),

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
          signedInSockets.add(ws);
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
        signedInSockets.delete(ws);
        if (!userId) anonymousSockets = Math.max(0, anonymousSockets - 1);
        // Bun automatically unsubscribes from all channels on close
      },
    },
  };
}
