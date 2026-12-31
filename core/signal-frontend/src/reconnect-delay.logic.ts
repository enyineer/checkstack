/** WebSocket close code 1001: the server is going away (rolling deploy). */
export const WS_CLOSE_GOING_AWAY = 1001;

/** Backoff cap for repeated failures. */
const MAX_DELAY_MS = 30_000;
/** Spread of the immediate reconnect after a 1001, so a fleet does not stampede. */
const GOING_AWAY_JITTER_MS = 1000;

/**
 * Decides how to reconnect after the socket closed.
 *
 * - A 1001 "going away" close is a planned restart of that pod: another pod is
 *   already serving, so reconnect almost at once (small random jitter) and do
 *   NOT count it as a failed attempt, so the backoff stays at its start.
 * - Any other close backs off exponentially (1s, 2s, 4s, ... max 30s).
 */
export function computeReconnect({
  attempts,
  closeCode,
  random = Math.random,
}: {
  attempts: number;
  closeCode: number;
  random?: () => number;
}): { delayMs: number; nextAttempts: number } {
  if (closeCode === WS_CLOSE_GOING_AWAY) {
    return {
      delayMs: Math.floor(random() * GOING_AWAY_JITTER_MS),
      nextAttempts: 0,
    };
  }
  return {
    delayMs: Math.min(1000 * 2 ** attempts, MAX_DELAY_MS),
    nextAttempts: attempts + 1,
  };
}
