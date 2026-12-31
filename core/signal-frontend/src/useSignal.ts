import { useEffect, useRef, useState } from "react";
import type { Signal } from "@checkstack/signal-common";
import { useSignalContext, type SignalAllCallback } from "./SignalProvider";

/**
 * Subscribe to a signal and receive typed payloads.
 *
 * Not called for a visitor who is not signed in: they get signals without a
 * payload, which only refresh the queries. A component that must react for them
 * too uses `useSubscribeAllSignals` and compares the `signalId`.
 *
 * The callback will be invoked whenever the signal is received.
 * Subscriptions are automatically cleaned up on unmount.
 *
 * Note: The callback is stored in a ref internally, so you don't need to
 * memoize it or worry about stale closures - the latest callback is always used.
 *
 * @example
 * ```tsx
 * import { NOTIFICATION_RECEIVED } from "@checkstack/notification-common";
 *
 * function NotificationHandler() {
 *   useSignal(NOTIFICATION_RECEIVED, (payload) => {
 *     console.log("New notification:", payload.title);
 *   });
 *
 *   return null;
 * }
 * ```
 */
export function useSignal<T>(
  signal: Signal<T>,
  callback: (payload: T) => void
): void {
  const { subscribe } = useSignalContext();

  // Store callback in ref to always use the latest version
  // This prevents stale closure issues without requiring consumers to memoize
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    // Create a stable wrapper that always calls the latest callback
    const stableCallback = (payload: T) => {
      callbackRef.current(payload);
    };

    return subscribe(signal, stableCallback);
  }, [signal, subscribe]);
}

/**
 * Get the WebSocket connection status.
 *
 * @example
 * ```tsx
 * function ConnectionIndicator() {
 *   const { isConnected } = useSignalConnection();
 *
 *   return (
 *     <div className={isConnected ? "text-green-500" : "text-red-500"}>
 *       {isConnected ? "Connected" : "Disconnected"}
 *     </div>
 *   );
 * }
 * ```
 */
export function useSignalConnection(): { isConnected: boolean } {
  const { isConnected } = useSignalContext();
  return { isConnected };
}

/**
 * Subscribe to ALL incoming signals. Used by the auto-invalidation layer.
 *
 * The callback receives `signalId`, `pluginId`, and the raw payload for every
 * signal message that arrives over the WebSocket. Subscriptions are automatically
 * cleaned up on unmount; the latest callback is always used (no stale closures).
 *
 * Component code should prefer the typed `useSignal(signal, ...)` hook over this.
 */
export function useSubscribeAllSignals(callback: SignalAllCallback): void {
  const { subscribeAll } = useSignalContext();

  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    const stableCallback: SignalAllCallback = (props) => {
      callbackRef.current(props);
    };

    return subscribeAll(stableCallback);
  }, [subscribeAll]);
}

/**
 * Run `callback` when the live connection is back after an interruption.
 * Signals sent meanwhile are lost, so catch up on what they would have changed.
 * Queries are refreshed by the app itself.
 */
export function useSignalReconnected(callback: () => void): void {
  const { subscribeReconnected } = useSignalContext();

  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(
    () => subscribeReconnected(() => callbackRef.current()),
    [subscribeReconnected],
  );
}

/**
 * When the last realtime signal arrived (any plugin), throttled so a burst of
 * signals re-renders the caller at most once per `throttleMs` (default 1s).
 * Feeds the shell's freshness marker.
 */
export function useSignalActivity({
  throttleMs = 1000,
}: { throttleMs?: number } = {}): { lastSignalAt: Date | undefined } {
  const [lastSignalAt, setLastSignalAt] = useState<Date | undefined>();
  const lastPublishedRef = useRef(0);
  const pendingRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  useEffect(
    () => () => {
      if (pendingRef.current !== undefined) clearTimeout(pendingRef.current);
    },
    [],
  );

  useSubscribeAllSignals(() => {
    const now = Date.now();
    const elapsed = now - lastPublishedRef.current;
    if (elapsed >= throttleMs) {
      lastPublishedRef.current = now;
      setLastSignalAt(new Date(now));
      return;
    }
    if (pendingRef.current !== undefined) return;
    pendingRef.current = setTimeout(() => {
      pendingRef.current = undefined;
      lastPublishedRef.current = Date.now();
      setLastSignalAt(new Date());
    }, throttleMs - elapsed);
  });

  return { lastSignalAt };
}
