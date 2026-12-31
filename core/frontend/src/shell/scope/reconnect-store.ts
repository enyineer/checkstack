/**
 * Bridge between the signal auto-invalidator (mounted above the router) and
 * the freshness marker: when the live connection last came back. Data loaded
 * before that moment may have missed changes. Browser-local UI state.
 */
export interface ReconnectStore {
  /** When the connection last came back; undefined while it never dropped. */
  reconnectedAt: () => Date | undefined;
  markReconnected: (at: Date) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createReconnectStore(): ReconnectStore {
  let last: Date | undefined;
  const listeners = new Set<() => void>();
  return {
    reconnectedAt: () => last,
    markReconnected: (at) => {
      last = at;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The shell's reconnect store. */
export const scopeReconnectStore = createReconnectStore();
