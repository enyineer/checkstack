import { createRegisteredContext } from "@checkstack/frontend-api";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import type { Signal } from "@checkstack/signal-common";
import { openSignalConnection } from "./signal-connection";

// =============================================================================
// CONTEXT TYPES
// =============================================================================

/**
 * Wildcard subscription callback. Fires for every incoming signal message
 * regardless of signalId, with the pluginId already extracted from the wire envelope.
 * Used by the auto-invalidation layer; not intended for component-level use.
 */
export type SignalAllCallback = (props: {
  signalId: string;
  pluginId: string;
  payload: unknown;
  /** The id of the one resource the signal is about; absent when plugin-wide. */
  resourceKey?: string;
}) => void;

interface SignalContextValue {
  /** Whether the WebSocket connection is established */
  isConnected: boolean;
  /** Subscribe to a specific signal. Returns an unsubscribe function. */
  subscribe<T>(signal: Signal<T>, callback: (payload: T) => void): () => void;
  /**
   * Subscribe to ALL incoming signals. Returns an unsubscribe function.
   * Used by the auto-invalidation layer to receive every message.
   */
  subscribeAll(callback: SignalAllCallback): () => void;
  /**
   * Be called whenever the connection is back after an interruption. Returns an
   * unsubscribe function.
   */
  subscribeReconnected(callback: () => void): () => void;
}

const SignalContext = createRegisteredContext<SignalContextValue | undefined>(
  "signal-frontend.SignalContext",
);

// =============================================================================
// SIGNAL PROVIDER
// =============================================================================

interface SignalProviderProps {
  children: React.ReactNode;
  /** Backend URL (defaults to VITE_BACKEND_URL environment variable) */
  backendUrl?: string;
}

/**
 * Provider component that manages the WebSocket connection for signals.
 *
 * Should be rendered inside AuthProvider, and only when a user is authenticated.
 *
 * @example
 * ```tsx
 * // In your app layout (only render when authenticated)
 * {user && (
 *   <SignalProvider>
 *     <AuthenticatedContent />
 *   </SignalProvider>
 * )}
 * ```
 */
export const SignalProvider: React.FC<SignalProviderProps> = ({
  children,
  backendUrl,
}) => {
  const [isConnected, setIsConnected] = useState(false);
  const listenersRef = useRef<Map<string, Set<(payload: unknown) => void>>>(
    new Map()
  );
  const allListenersRef = useRef<Set<SignalAllCallback>>(new Set());
  const reconnectedListenersRef = useRef<Set<() => void>>(new Set());

  useEffect(() => {
    // Determine WebSocket URL - use provided backendUrl or VITE_API_BASE_URL
    const baseUrl = backendUrl ?? import.meta.env.VITE_API_BASE_URL;

    if (!baseUrl) {
      console.warn(
        "SignalProvider: No backend URL configured. WebSocket connection disabled."
      );
      return;
    }

    const wsUrl = baseUrl.replace(/^http/, "ws") + "/api/signals/ws";

    const connection = openSignalConnection({
      url: wsUrl,
      onConnectedChange: setIsConnected,
      onReconnected: () => {
        for (const callback of reconnectedListenersRef.current) callback();
      },
      onMessage: (message) => {
        // Ignore "connected" and "pong" messages
        if (message.type !== "signal") return;
        // Without a payload (a visitor who is not signed in) there is nothing to
        // hand to a listener of the signal; the queries still refresh.
        const listeners =
          message.payload === undefined
            ? undefined
            : listenersRef.current.get(message.signalId);
        if (listeners) {
          for (const callback of listeners) {
            callback(message.payload);
          }
        }
        // Notify wildcard listeners (auto-invalidator etc.)
        for (const callback of allListenersRef.current) {
          callback({
            signalId: message.signalId,
            pluginId: message.pluginId,
            payload: message.payload,
            resourceKey: message.resourceKey,
          });
        }
      },
    });

    return () => connection.dispose();
  }, [backendUrl]);

  const subscribe = useCallback(
    <T,>(signal: Signal<T>, callback: (payload: T) => void) => {
      const signalId = signal.id;

      if (!listenersRef.current.has(signalId)) {
        listenersRef.current.set(signalId, new Set());
      }
      listenersRef.current
        .get(signalId)!
        .add(callback as (payload: unknown) => void);

      // Return unsubscribe function
      return () => {
        listenersRef.current
          .get(signalId)
          ?.delete(callback as (payload: unknown) => void);
      };
    },
    []
  );

  const subscribeAll = useCallback((callback: SignalAllCallback) => {
    allListenersRef.current.add(callback);
    return () => {
      allListenersRef.current.delete(callback);
    };
  }, []);

  const subscribeReconnected = useCallback((callback: () => void) => {
    reconnectedListenersRef.current.add(callback);
    return () => {
      reconnectedListenersRef.current.delete(callback);
    };
  }, []);

  const value: SignalContextValue = {
    isConnected,
    subscribe,
    subscribeAll,
    subscribeReconnected,
  };

  return (
    <SignalContext.Provider value={value}>{children}</SignalContext.Provider>
  );
};

// =============================================================================
// CONTEXT HOOK
// =============================================================================

/**
 * Access the SignalContext. Must be used within a SignalProvider.
 */
export const useSignalContext = () => {
  const context = useContext(SignalContext);
  if (!context) {
    throw new Error("useSignalContext must be used within a SignalProvider");
  }
  return context;
};
