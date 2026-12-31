/** The longest wait between two tries, whatever keeps failing. */
const MAX_WAIT_MS = 60_000;

/** 1, 2, 4, 8 ... times `baseMs`, never more than a minute. `attempt` starts at 0. */
export function backoffMs({ attempt, baseMs }: { attempt: number; baseMs: number }): number {
  return Math.min(MAX_WAIT_MS, baseMs * 2 ** Math.min(attempt, 16));
}
