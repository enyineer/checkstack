import { useCallback, useSyncExternalStore } from "react";

/**
 * One shared ticker per interval. Every component that asks for "now, every
 * 10s" shares a single `setInterval`, so a page with fifty freshness labels
 * still runs one timer. The timer stops when the last subscriber leaves.
 *
 * This is browser-local UI state (a clock), not shared application state.
 */
interface Ticker {
  now: number;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setInterval> | undefined;
}

/** @perCopy each copy may run its own timer. */
const tickers = new Map<number, Ticker>();

function getTicker(intervalMs: number): Ticker {
  let ticker = tickers.get(intervalMs);
  if (!ticker) {
    ticker = { now: Date.now(), listeners: new Set(), timer: undefined };
    tickers.set(intervalMs, ticker);
  }
  return ticker;
}

/** Subscribe to the shared ticker for `intervalMs`. Returns the unsubscribe. */
export function subscribeNow({
  intervalMs,
  listener,
}: {
  intervalMs: number;
  listener: () => void;
}): () => void {
  const ticker = getTicker(intervalMs);
  ticker.listeners.add(listener);
  if (ticker.timer === undefined) {
    ticker.now = Date.now();
    ticker.timer = setInterval(() => {
      ticker.now = Date.now();
      for (const l of ticker.listeners) l();
    }, intervalMs);
  }
  return () => {
    ticker.listeners.delete(listener);
    if (ticker.listeners.size === 0 && ticker.timer !== undefined) {
      clearInterval(ticker.timer);
      ticker.timer = undefined;
      tickers.delete(intervalMs);
    }
  };
}

/** Number of live timers (for tests). */
export function activeNowTickerCount(): number {
  let count = 0;
  for (const t of tickers.values()) if (t.timer !== undefined) count += 1;
  return count;
}

/** Current time, re-rendering every `intervalMs` on a shared timer. */
export function useNow({ intervalMs }: { intervalMs: number }): Date {
  const subscribe = useCallback(
    (listener: () => void) => subscribeNow({ intervalMs, listener }),
    [intervalMs],
  );
  const now = useSyncExternalStore(
    subscribe,
    () => getTicker(intervalMs).now,
    () => getTicker(intervalMs).now,
  );
  return new Date(now);
}
