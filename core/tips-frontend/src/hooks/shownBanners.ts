import { useSyncExternalStore } from "react";

/**
 * How many tip banners the page shows right now. One tip at a time: while a
 * banner explains the page, the light bulbs next to its buttons stay away.
 */
let shown = 0;
const listeners = new Set<() => void>();

function change(by: 1 | -1): void {
  shown += by;
  for (const listener of listeners) listener();
}

/** Register a visible banner; the returned function takes it back. */
export function announceBanner(): () => void {
  change(1);
  return () => change(-1);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether any tip banner is visible. */
export function useBannerShown(): boolean {
  return useSyncExternalStore(subscribe, () => shown > 0, () => false);
}
