import { sharedState } from "@checkstack/common";
import { useEffect } from "react";

/**
 * Findability events: a tiny, generic in-browser bus the shell, the command
 * palette and foundation components EMIT into, so they never import the
 * plugin that measures them (dependency direction). The navigation plugin
 * subscribes ONLY while an admin has turned findability telemetry on; with no
 * subscriber, emitting is a loop over an empty set.
 *
 * Events carry no user identity. The subscriber aggregates them into counters
 * before anything leaves the browser.
 */
export type FindabilityEvent =
  /** A command palette result was chosen. */
  | { type: "search.selected"; query: string; resultCount: number }
  /** The palette closed without a choice after the user typed a query. */
  | { type: "search.abandoned"; query: string; resultCount: number }
  /** A "Page not found" (or a page's own not-found state) was shown. */
  | { type: "page.notFound" }
  /** A page showed an empty state. */
  | { type: "page.emptyState" }
  /** An old URL was redirected to its canonical one. */
  | { type: "page.legacyRedirect" };

export type FindabilityListener = (event: FindabilityEvent) => void;

const listeners = sharedState({
  key: "frontend-api.findabilityListeners",
  create: () => new Set<FindabilityListener>(),
});

/** Emit an event to the current subscribers (none while telemetry is off). */
export function emitFindabilityEvent(event: FindabilityEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // A broken subscriber must never break the page that emitted.
    }
  }
}

/** Subscribe to findability events; returns the unsubscribe function. */
export function subscribeFindabilityEvents(
  listener: FindabilityListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Emit a page-level findability event once when the calling component
 * mounts (e.g. a not-found view or an empty state).
 */
export function useFindabilityPageEvent(
  type: "page.notFound" | "page.emptyState" | "page.legacyRedirect",
): void {
  useEffect(() => {
    emitFindabilityEvent({ type });
  }, [type]);
}
