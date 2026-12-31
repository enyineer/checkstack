import type {
  RegisteredStorageAdapter,
  StorageBackend,
} from "@checkstack/storage-backend-api";

/**
 * The connected backends this pod holds, one per adapter.
 *
 * A pooled connection is valid only for the exact settings it was built from:
 * every operation reads the saved settings from the database and asks the pool,
 * so a change made on ANY pod replaces the connection on the next call (the old
 * one is closed). The pool never decides what the settings are, so it can never
 * serve a stale answer; it only saves rebuilding a client per call and gives an
 * adapter a place to release it (`StorageBackend.close`).
 *
 * It is pod-local bookkeeping about live sockets, never a source of truth: a pod
 * that restarts simply connects again.
 */
export interface ConnectionPool {
  /**
   * The backend for `adapter` with `config`: the pooled one when the settings
   * are unchanged, otherwise a new connection (the replaced one is closed).
   */
  acquire(args: {
    adapter: RegisteredStorageAdapter;
    config: unknown;
  }): Promise<StorageBackend>;
  /** Close and forget one adapter's connection (its plugin was uninstalled). */
  release(args: { adapterId: string }): Promise<void>;
  /** Close every connection (shutdown). */
  closeAll(): Promise<void>;
  /** The adapters this pod currently holds a connection for. */
  heldAdapterIds(): string[];
}

interface Held {
  configKey: string;
  /** Settled when the connection is up; shared by concurrent callers. */
  backend: Promise<StorageBackend>;
}

/** A stable string for a settings object (key order does not matter). */
function configKeyOf({ config }: { config: unknown }): string {
  return JSON.stringify(config, (_key, value: unknown) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value as Record<string, unknown>).toSorted(
            ([a], [b]) => a.localeCompare(b),
          ),
        )
      : value,
  );
}

export function createConnectionPool({
  onCloseError,
}: {
  /** Called when a backend's `close()` throws; closing never blocks the caller. */
  onCloseError?: (args: { adapterId: string; error: unknown }) => void;
} = {}): ConnectionPool {
  const held = new Map<string, Held>();

  const close = async ({
    adapterId,
    entry,
  }: {
    adapterId: string;
    entry: Held;
  }): Promise<void> => {
    try {
      const backend = await entry.backend;
      await backend.close?.();
    } catch (error) {
      onCloseError?.({ adapterId, error });
    }
  };

  return {
    async acquire({ adapter, config }) {
      const configKey = configKeyOf({ config });
      const current = held.get(adapter.id);
      if (current && current.configKey === configKey) {
        try {
          return await current.backend;
        } catch (error) {
          // A failed connection is never kept: the next call tries again.
          if (held.get(adapter.id) === current) held.delete(adapter.id);
          throw error;
        }
      }
      const entry: Held = {
        configKey,
        backend: adapter.connect({ config }),
      };
      held.set(adapter.id, entry);
      if (current) void close({ adapterId: adapter.id, entry: current });
      try {
        return await entry.backend;
      } catch (error) {
        if (held.get(adapter.id) === entry) held.delete(adapter.id);
        throw error;
      }
    },

    async release({ adapterId }) {
      const entry = held.get(adapterId);
      if (!entry) return;
      held.delete(adapterId);
      await close({ adapterId, entry });
    },

    async closeAll() {
      const entries = [...held.entries()];
      held.clear();
      await Promise.all(
        entries.map(([adapterId, entry]) => close({ adapterId, entry })),
      );
    },

    heldAdapterIds: () => [...held.keys()],
  };
}
