import type { ServerToClientMessage } from "@checkstack/signal-common";
import { computeReconnect } from "./reconnect-delay.logic";

/** `WebSocket.CONNECTING` / `WebSocket.OPEN`, without needing the global. */
const CONNECTING = 0;
const OPEN = 1;
/** Normal closure. */
const CLOSE_NORMAL = 1000;

export interface SignalConnectionOptions {
  /** `ws(s)://<backend>/api/signals/ws`. */
  url: string;
  /** Opens a socket. Defaults to the global `WebSocket`; injectable for tests. */
  createSocket?: (url: string) => WebSocket;
  onMessage: (message: ServerToClientMessage) => void;
  onConnectedChange: (connected: boolean) => void;
  /**
   * The socket is open after a time without one. Signals are not repeated, so
   * whatever was sent meanwhile is missing.
   */
  onReconnected?: () => void;
  logger?: Pick<Console, "error">;
  random?: () => number;
}

export interface SignalConnection {
  /** Stop for good: no reconnect, no error log, the socket closes cleanly. */
  dispose: () => void;
}

/**
 * The signals WebSocket of one mounted `SignalProvider`, reconnecting with
 * backoff until disposed.
 *
 * The first socket is opened on the next macrotask, not synchronously: React's
 * StrictMode (dev) mounts, disposes and mounts an effect again in one go, and a
 * socket opened by the first mount would be closed mid-handshake. The browser
 * reports that as "WebSocket is closed before the connection is established"
 * and fires `error`, so every page load logged an error and opened two
 * sockets. Deferring means the disposed first mount never opens one.
 *
 * Disposing a socket that is still connecting does not call `close()` (which
 * logs that same browser error): the socket is closed as soon as it opens, and
 * its events no longer reach the caller.
 */
export function openSignalConnection({
  url,
  createSocket = (target) => new WebSocket(target),
  onMessage,
  onConnectedChange,
  onReconnected,
  logger = console,
  random,
}: SignalConnectionOptions): SignalConnection {
  let disposed = false;
  let socket: WebSocket | undefined;
  let attempts = 0;
  // Also when the very first attempt failed: the page loaded its data before.
  let missedSignals = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = () => {
    timer = undefined;
    if (disposed) return;
    if (socket?.readyState === OPEN || socket?.readyState === CONNECTING) {
      return;
    }

    const ws = createSocket(url);
    socket = ws;

    ws.addEventListener("open", () => {
      if (disposed) {
        ws.close(CLOSE_NORMAL);
        return;
      }
      attempts = 0;
      onConnectedChange(true);
      if (missedSignals) onReconnected?.();
      missedSignals = false;
    });

    ws.addEventListener("close", (event: CloseEvent) => {
      if (disposed || socket !== ws) return;
      onConnectedChange(false);
      missedSignals = true;
      // A 1001 "going away" close is a planned restart of that pod: reconnect
      // almost at once (another pod is serving). Anything else backs off.
      const { delayMs, nextAttempts } = computeReconnect({
        attempts,
        closeCode: event.code,
        random,
      });
      attempts = nextAttempts;
      timer = setTimeout(connect, delayMs);
    });

    ws.addEventListener("error", (event) => {
      if (disposed) return;
      logger.error("SignalProvider: WebSocket error", event);
    });

    ws.addEventListener("message", (event: MessageEvent<string>) => {
      if (disposed) return;
      try {
        const message: ServerToClientMessage = JSON.parse(event.data);
        onMessage(message);
      } catch (error) {
        logger.error("SignalProvider: Failed to parse message", error);
      }
    });
  };

  timer = setTimeout(connect, 0);

  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      // A connecting socket is closed by its `open` listener instead.
      if (socket?.readyState === OPEN) socket.close(CLOSE_NORMAL);
    },
  };
}
