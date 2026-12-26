import type {
  RateLimiterService,
  RateLimitVerdict,
} from "@checkstack/backend-api";

export type FakeRateLimiter = RateLimiterService & {
  /** Current windows by key. */
  windows: Map<string, { count: number; windowStart: number }>;
};

/**
 * In-memory stand-in for `coreServices.rateLimiter` with its contract: fixed
 * windows per key, a refused take counts against nothing, a window that started
 * `windowMs` or longer ago restarts. Each take is synchronous between its read
 * and write, so concurrent takes in one process count exactly (as the real
 * Postgres step does across pods; that is tested in core/backend).
 */
export function createFakeRateLimiter({
  now = () => Date.now(),
}: { now?: () => number } = {}): FakeRateLimiter {
  const windows = new Map<string, { count: number; windowStart: number }>();
  return {
    windows,
    async take({ key, max, windowMs }): Promise<RateLimitVerdict> {
      const at = now();
      const stored = windows.get(key);
      const current =
        !stored || at - stored.windowStart >= windowMs
          ? { count: 0, windowStart: at }
          : stored;
      if (current.count >= max) {
        return {
          allowed: false,
          retryAfterMs: Math.max(1000, current.windowStart + windowMs - at),
        };
      }
      windows.set(key, {
        count: current.count + 1,
        windowStart: current.windowStart,
      });
      return { allowed: true };
    },
  };
}
