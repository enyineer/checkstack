import { sharedState } from "@checkstack/common";
import { useSyncExternalStore } from "react";

/**
 * How many tip banners the page shows right now. One tip at a time: while a
 * banner explains the page, the light bulbs next to its buttons stay away.
 */
const banners = sharedState({
  key: "tips-frontend.shownBanners",
  create: (): { shown: number; listeners: Set<() => void> } => ({ shown: 0, listeners: new Set() }),
});

function change(by: 1 | -1): void {
  banners.shown += by;
  for (const listener of banners.listeners) listener();
}

/** Register a visible banner; the returned function takes it back. */
export function announceBanner(): () => void {
  change(1);
  return () => change(-1);
}

function subscribe(listener: () => void): () => void {
  banners.listeners.add(listener);
  return () => banners.listeners.delete(listener);
}

/** Whether any tip banner is visible. */
export function useBannerShown(): boolean {
  return useSyncExternalStore(subscribe, () => banners.shown > 0, () => false);
}
