import { resolveText } from "@checkstack/common";
import {
  StorageAdapterUnavailableError,
  StorageNotConfiguredError,
  StorageObjectTooLargeError,
  StorageUnknownNamespaceError,
  bytesToStream,
  isReadableStream,
  streamToBytes,
  type RegisteredStorageAdapter,
  type StorageBackend,
  type StorageNamespaceDefinition,
  type StorageService,
} from "@checkstack/storage-backend-api";
import type { StorageSizeClass } from "@checkstack/storage-common";
import type { AdapterConfigStore } from "./adapter-config";
import type { AdapterRegistry } from "./adapter-registry";
import {
  resolveAdapterSecrets,
  type AdapterSecretResolver,
} from "./adapter-secrets";
import type { ConnectionPool } from "./connection-pool";
import type { NamespaceRegistry } from "./namespace-registry";
import type { ObjectIndex } from "./object-index";

const DEFAULT_CONTENT_TYPE = "application/octet-stream";

/** An adapter ready to use: the registered adapter plus a connected backend. */
export interface ConnectedAdapter {
  adapter: RegisteredStorageAdapter;
  backend: StorageBackend;
}

/**
 * Connect the adapter `adapterId` with its saved settings. The saved settings
 * are read on EVERY call and handed to the pool, which reuses the connection
 * only while they are unchanged, so a settings change made on any pod is seen by
 * every pod on its next operation (the pool never decides what the settings are).
 */
export function createAdapterConnector({
  registry,
  configs,
  secrets,
  pool,
}: {
  registry: AdapterRegistry;
  configs: AdapterConfigStore;
  secrets: AdapterSecretResolver;
  pool: ConnectionPool;
}) {
  return async function connect({
    adapterId,
  }: {
    adapterId: string;
  }): Promise<ConnectedAdapter> {
    const adapter = registry.get(adapterId);
    if (!adapter) throw new StorageAdapterUnavailableError({ adapterId });
    const config = await configs.resolve({ adapterId });
    if (config === undefined) {
      throw new StorageAdapterUnavailableError({
        adapterId,
        cause: new Error("The adapter has no saved settings."),
      });
    }
    try {
      const resolved = await resolveAdapterSecrets({
        secrets,
        adapter,
        config,
      });
      return {
        adapter,
        backend: await pool.acquire({ adapter, config: resolved }),
      };
    } catch (error) {
      throw new StorageAdapterUnavailableError({ adapterId, cause: error });
    }
  };
}
export type AdapterConnector = ReturnType<typeof createAdapterConnector>;

/**
 * The storage service without namespace registration: every operation on
 * objects. Namespaces belong to the registering plugin, so a feature gets this
 * core wrapped by {@link bindStorageService}; the platform's own jobs (clean-up,
 * move) use the core directly.
 */
export type StorageCore = Omit<StorageService, "registerNamespace"> & {
  /**
   * The clean-up's delete: removes the object only when it was not used since
   * `usedBefore`. False when it was kept.
   */
  deleteUnused(args: {
    namespace: string;
    sha256: string;
    usedBefore: Date;
  }): Promise<boolean>;
};

/**
 * The service feature plugins use. Every byte streams through; the object
 * index records which adapter holds each object so reads stay correct while
 * objects move between adapters.
 */
export function createStorageService({
  namespaces,
  configs,
  index,
  connect,
  warn,
}: {
  namespaces: NamespaceRegistry;
  configs: AdapterConfigStore;
  index: ObjectIndex;
  connect: AdapterConnector;
  warn: (message: string) => void;
}): StorageCore {
  const requireNamespace = ({
    namespace,
  }: {
    namespace: string;
  }): StorageNamespaceDefinition => {
    const definition = namespaces.get(namespace);
    if (!definition) throw new StorageUnknownNamespaceError({ namespace });
    return definition;
  };

  /** The adapter a new object of `sizeClass` goes to, or throws when there is none. */
  const resolveWriteAdapter = async ({
    namespace,
    sizeClass,
  }: {
    namespace: string;
    sizeClass: StorageSizeClass;
  }): Promise<ConnectedAdapter> => {
    const selection = await configs.classSelection({ sizeClass });
    if (selection.state !== "ready" || !selection.adapterId) {
      throw new StorageNotConfiguredError({ namespace, sizeClass });
    }
    return connect({ adapterId: selection.adapterId });
  };

  const stored = async ({
    namespace,
    sha256,
  }: {
    namespace: string;
    sha256: string;
  }) => index.get({ namespace, sha256 });

  return {
    async getNamespaceState({ namespace }) {
      const { sizeClass } = requireNamespace({ namespace });
      const selection = await configs.classSelection({ sizeClass });
      if (selection.state === "ready" && selection.adapterId) {
        return { state: "ready", sizeClass, adapterId: selection.adapterId };
      }
      return {
        state: "unconfigured",
        sizeClass,
        message: new StorageNotConfiguredError({ namespace, sizeClass })
          .message,
      };
    },

    async put({ namespace, sha256, size, contentType, body }) {
      const definition = requireNamespace({ namespace });
      // Touched first: from here on the clean-up leaves the object alone for
      // another grace period.
      const existing = await index.touch({ namespace, sha256 });
      if (existing) {
        // Content addressed: the same bytes are already stored. Confirm the
        // adapter really still has them before trusting the index.
        const holder = await connect({ adapterId: existing.adapterId }).catch(
          () => {},
        );
        const present = holder
          ? await holder.backend.head({ namespace, sha256 }).catch(() => {})
          : undefined;
        if (present?.size === existing.size) {
          if (isReadableStream(body)) await body.cancel().catch(() => {});
          return existing;
        }
        warn(
          `Storage object ${namespace}/${sha256} is indexed on "${existing.adapterId}" but ${present ? "incomplete" : "missing"} there; storing it again.`,
        );
      }

      const target = await resolveWriteAdapter({
        namespace,
        sizeClass: definition.sizeClass,
      });
      if (!target.adapter.sizeClasses.includes(definition.sizeClass)) {
        throw new StorageNotConfiguredError({
          namespace,
          sizeClass: definition.sizeClass,
        });
      }
      const limit = target.adapter.capabilities.maxObjectBytes;
      if (limit !== null && size > limit) {
        throw new StorageObjectTooLargeError({
          size,
          maxObjectBytes: limit,
          adapterName: resolveText(target.adapter.label),
        });
      }

      const stream = isReadableStream(body)
        ? body
        : bytesToStream({ bytes: body });
      await target.backend.put({
        namespace,
        sha256,
        size,
        contentType: contentType ?? DEFAULT_CONTENT_TYPE,
        body: stream,
      });

      if (existing) {
        await index.repoint({
          namespace,
          sha256,
          adapterId: target.adapter.id,
        });
        return { ...existing, adapterId: target.adapter.id };
      }
      return index.insert({
        object: {
          namespace,
          sha256,
          size,
          contentType: contentType ?? DEFAULT_CONTENT_TYPE,
          adapterId: target.adapter.id,
        },
      });
    },

    async get({ namespace, sha256, range }) {
      requireNamespace({ namespace });
      const row = await stored({ namespace, sha256 });
      if (!row) return;
      const holder = await connect({ adapterId: row.adapterId });
      const result = await holder.backend.get({
        namespace,
        sha256,
        ...(range ? { range } : {}),
      });
      if (!result) {
        warn(
          `Storage object ${namespace}/${sha256} is indexed on "${row.adapterId}" but missing there.`,
        );
        return;
      }
      return { ...result, adapterId: row.adapterId };
    },

    async getBytes({ namespace, sha256, maxBytes }) {
      requireNamespace({ namespace });
      const row = await stored({ namespace, sha256 });
      if (!row) return;
      if (row.size > maxBytes) {
        throw new StorageObjectTooLargeError({
          size: row.size,
          maxObjectBytes: maxBytes,
          adapterName: "in-memory read",
        });
      }
      const holder = await connect({ adapterId: row.adapterId });
      const result = await holder.backend.get({ namespace, sha256 });
      if (!result) return;
      return streamToBytes({ stream: result.stream, maxBytes });
    },

    async head({ namespace, sha256 }) {
      requireNamespace({ namespace });
      return stored({ namespace, sha256 });
    },

    async has({ namespace, sha256 }) {
      requireNamespace({ namespace });
      const row = await stored({ namespace, sha256 });
      if (!row) return false;
      const holder = await connect({ adapterId: row.adapterId }).catch(
        () => {},
      );
      if (!holder) return false;
      const present = await holder.backend.head({ namespace, sha256 });
      if (present?.size !== row.size) return false;
      // The caller is about to rely on it instead of storing it again.
      return (await index.touch({ namespace, sha256 })) !== undefined;
    },

    async deleteUnused({ namespace, sha256, usedBefore }) {
      requireNamespace({ namespace });
      return index.removeUnused({
        namespace,
        sha256,
        usedBefore,
        deleteBytes: async (object) => {
          const holder = await connect({ adapterId: object.adapterId });
          await holder.backend.delete({ namespace, sha256 });
        },
      });
    },

    async delete({ namespace, sha256 }) {
      requireNamespace({ namespace });
      const row = await stored({ namespace, sha256 });
      if (!row) return;
      const holder = await connect({ adapterId: row.adapterId });
      await holder.backend.delete({ namespace, sha256 });
      await index.remove({ namespace, sha256 });
    },

    async list({ namespace, cursor, limit }) {
      requireNamespace({ namespace });
      return index.list({
        namespace,
        ...(cursor ? { cursor } : {}),
        limit: Math.min(Math.max(limit ?? 100, 1), 500),
      });
    },
  } satisfies StorageCore;
}

/**
 * The storage service as ONE plugin sees it: the shared core plus a
 * `registerNamespace` that registers on behalf of `owner`. The namespace is the
 * plugin's (a duplicate or a foreign id throws naming the plugins) and leaves
 * with it when the plugin is uninstalled.
 */
export function bindStorageService({
  core,
  namespaces,
  owner,
}: {
  core: StorageCore;
  namespaces: NamespaceRegistry;
  owner: { pluginId: string };
}): StorageService {
  return {
    ...core,
    registerNamespace(definition) {
      namespaces.register({ definition, owner });
    },
  };
}

export { type StoredObject } from "@checkstack/storage-backend-api";
