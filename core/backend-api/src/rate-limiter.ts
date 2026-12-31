/**
 * Cluster-wide fixed-window rate limits (`coreServices.rateLimiter`).
 *
 * A plugin that must cap how often a caller does something expensive or
 * abusable (an outbound probe, a code send) takes one unit per attempt. The
 * count is ONE atomic Postgres step (an upsert that takes the row lock), the
 * same primitive the verification-code issue limits use, so the limit holds
 * exactly across any number of pods: concurrent takes on different pods queue
 * on the row and count on top of each other. Keys are namespaced per plugin.
 *
 * ```ts
 * import { ORPCError } from "@orpc/server";
 *
 * const verdict = await rateLimiter.take({
 *   key: `test-now:user:${user.id}`,
 *   max: 10,
 *   windowMs: 60_000,
 * });
 * if (!verdict.allowed) throw new ORPCError("TOO_MANY_REQUESTS");
 * ```
 *
 * A refused take counts against nothing. Storage errors propagate (the limiter
 * fails CLOSED): a caller that would rather fail open must catch explicitly.
 */

/** Longest supported window. Ended windows are swept hourly. */
export const RATE_LIMIT_MAX_WINDOW_MS = 3_600_000;

export type RateLimitVerdict =
  | { allowed: true }
  | {
      allowed: false;
      /** When the window ends and the caller may try again (at least 1s). */
      retryAfterMs: number;
    };

export interface RateLimiterService {
  /**
   * Count one attempt for `key`, or refuse it when `max` attempts were already
   * counted in the current window. A window that started `windowMs` or longer
   * ago restarts now. `windowMs` must be between 1 ms and
   * {@link RATE_LIMIT_MAX_WINDOW_MS}; `max` at least 1.
   */
  take(input: {
    key: string;
    max: number;
    windowMs: number;
  }): Promise<RateLimitVerdict>;
}
