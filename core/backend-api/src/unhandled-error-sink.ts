import { sharedState } from "@checkstack/common";

/**
 * A server-side error the RPC layer could not map to a client rejection (a
 * genuine 500). Emitted by the backend's central RPC error path so platform
 * plugins can observe failures without the backend importing them.
 */
export interface UnhandledErrorEvent {
  error: unknown;
  /** The plugin whose router was handling the request, when known. */
  pluginId: string | undefined;
}

type UnhandledErrorListener = (event: UnhandledErrorEvent) => void;

/**
 * Process-local listener list. This is pure wiring (who wants to hear about an
 * error raised in THIS process), never a source of truth, so it is correct for
 * it to be pod-local.
 */
const listeners = sharedState({
  key: "backend-api.unhandledErrorListeners",
  create: () => new Set<UnhandledErrorListener>(),
});

/** Subscribe to unhandled server errors. Returns an unsubscribe function. */
export function onUnhandledError(listener: UnhandledErrorListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Tell every listener about an unhandled server error. Never throws: a
 * misbehaving listener must not change how the request fails.
 */
export function notifyUnhandledError(event: UnhandledErrorEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Observers must never affect the request.
    }
  }
}
