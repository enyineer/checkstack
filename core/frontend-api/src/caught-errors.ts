import { sharedState } from "@checkstack/common";
/**
 * Caught errors: a tiny, generic in-browser bus the app's React error
 * boundaries report into, so a render error they contain (which never reaches
 * `window.onerror`) can still be observed by a subscriber, without the
 * boundary importing the plugin that observes it (dependency direction). With
 * no subscriber, reporting is a loop over an empty set.
 */
export type CaughtErrorListener = (error: unknown) => void;

const listeners = sharedState({
  key: "frontend-api.caughtErrorListeners",
  create: () => new Set<CaughtErrorListener>(),
});

/** Report an error an error boundary caught. Never throws. */
export function reportCaughtError({ error }: { error: unknown }): void {
  for (const listener of listeners) {
    try {
      listener(error);
    } catch {
      // A broken subscriber must never break the boundary that reported.
    }
  }
}

/** Subscribe to caught errors; returns the unsubscribe function. */
export function subscribeCaughtErrors(listener: CaughtErrorListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
