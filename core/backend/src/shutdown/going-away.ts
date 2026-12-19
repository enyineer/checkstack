/** WebSocket close code 1001: "going away" (the server is shutting down). */
export const WS_CLOSE_GOING_AWAY = 1001;

/** The slice of a WebSocket the shutdown needs. */
export interface ClosableSocket {
  close: (code?: number, reason?: string) => void;
}

/**
 * Sends a proper close frame (1001 "going away") on every open socket so
 * browsers and satellites notice at once and reconnect to another pod instead
 * of waiting for a TCP reset. A socket that throws on close (already closing)
 * is skipped. Returns how many sockets were asked to close.
 */
export function closeSocketsGoingAway({
  sockets,
  reason = "Server shutting down",
}: {
  sockets: Iterable<ClosableSocket>;
  reason?: string;
}): number {
  let closed = 0;
  for (const socket of sockets) {
    try {
      socket.close(WS_CLOSE_GOING_AWAY, reason);
      closed += 1;
    } catch {
      // Already closing or closed: nothing to do.
    }
  }
  return closed;
}
