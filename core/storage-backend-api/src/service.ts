import { pluginMetadata } from "@checkstack/storage-common";
import { createServiceRef } from "@checkstack/backend-api";
import type { Text } from "@checkstack/common";
import type { StorageSizeClass } from "@checkstack/storage-common";
import type { StorageByteRange, StorageReadResult } from "./adapter";

/**
 * What a feature declares to own a slice of storage. The namespace id is
 * PERSISTED (the index, the adapters' files and keys name it), so it is
 * verified, never rewritten: it must be your plugin's id or start with
 * `<pluginId>-` (`script-packages`, `voice-speech`). Registering another
 * plugin's namespace throws, and so does registering the same id twice.
 */
export interface StorageNamespaceDefinition {
  /** The namespace id (lower-case letters, digits, hyphens). PERSISTED, never rename. */
  id: string;
  /** `small`: the Postgres adapter may hold it. `large`: it never lives in Postgres. */
  sizeClass: StorageSizeClass;
  /**
   * What people call the feature ("Script packages", "Voice speech"), shown as
   * the title on the Storage page.
   */
  label: Text;
  /** One line: what the feature keeps here (shown on the Storage page). */
  description: Text;
  /**
   * Every SHA-256 the feature still references. The clean-up calls it (from
   * any pod) and deletes objects older than the grace period that are NOT in
   * the result. Read it from the feature's own durable tables, never from
   * memory. Omit it and the clean-up never deletes from this namespace.
   * `signal` aborts when the clean-up gives up on the run; stop reading then.
   */
  listReferenced?: (args: {
    signal: AbortSignal;
    namespace: string;
  }) => Promise<Iterable<string>> | AsyncIterable<string>;
  /** How long an unreferenced object is kept (default 24 hours). */
  gcGraceMs?: number;
}

/** One stored object, from the platform's index. */
export interface StoredObject {
  namespace: string;
  sha256: string;
  size: number;
  contentType: string;
  /** The adapter that holds the bytes. */
  adapterId: string;
  createdAt: Date;
  /** When it was last stored or confirmed for reuse (the clean-up's clock). */
  lastUsedAt: Date;
}

/** Whether a namespace can store right now, and where. */
export type NamespaceState =
  | { state: "ready"; sizeClass: StorageSizeClass; adapterId: string }
  | {
      state: "unconfigured";
      sizeClass: StorageSizeClass;
      /** What to tell the person (e.g. "No large-file storage is configured..."). */
      message: string;
    };

/**
 * The storage platform as a feature plugin sees it. Depend on it with
 * `deps: { storage: storageServiceRef }`, register your namespace in `init`,
 * then store and read objects by `(namespace, sha256)`.
 *
 * Content addressed: you state the SHA-256 and size of what you store, the
 * platform verifies them while writing, and a mismatch stores nothing.
 */
export interface StorageService {
  /**
   * Declare a namespace. Call once per pod from `init` (it is code, not state).
   * The service you got is bound to your plugin: the namespace belongs to it,
   * and is removed when the plugin is uninstalled.
   */
  registerNamespace(definition: StorageNamespaceDefinition): void;

  /**
   * Whether the namespace can store now. A feature calls this to show "no
   * large-file storage configured" instead of failing on its first write.
   */
  getNamespaceState(args: { namespace: string }): Promise<NamespaceState>;

  /**
   * Store an object on the namespace's active adapter, streaming. The platform
   * hashes the bytes while writing and rejects with `StorageIntegrityError` when
   * size or SHA-256 differ from what you declared. A `Uint8Array` body is for
   * small in-memory data; pass a stream for anything big. Storing an object
   * that already exists is a no-op. Throws `StorageNotConfiguredError` when the
   * class has no adapter.
   */
  put(args: {
    namespace: string;
    sha256: string;
    size: number;
    contentType?: string;
    body: ReadableStream<Uint8Array> | Uint8Array;
  }): Promise<StoredObject>;

  /** The object as a stream (optionally a byte range), or `undefined` when unknown. */
  get(args: {
    namespace: string;
    sha256: string;
    range?: StorageByteRange;
  }): Promise<(StorageReadResult & { adapterId: string }) | undefined>;

  /**
   * The whole object in memory, for SMALL objects. Fails with
   * `StorageObjectTooLargeError` past `maxBytes` rather than reading it.
   */
  getBytes(args: {
    namespace: string;
    sha256: string;
    maxBytes: number;
  }): Promise<Uint8Array | undefined>;

  /** The index entry (size, adapter, created), or `undefined` when unknown. */
  head(args: {
    namespace: string;
    sha256: string;
  }): Promise<StoredObject | undefined>;

  /**
   * Whether the object is stored. A `true` answer also counts as a use: the
   * clean-up keeps the object for another grace period, so the caller can
   * reference it instead of storing it again.
   */
  has(args: { namespace: string; sha256: string }): Promise<boolean>;

  /** Delete the object from its adapter and the index. Idempotent. */
  delete(args: { namespace: string; sha256: string }): Promise<void>;

  /** Page through the namespace's objects (newest first). */
  list(args: {
    namespace: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: StoredObject[]; nextCursor?: string }>;
}

/**
 * Provided by `storage-backend` as a service bound to each consuming plugin;
 * consumed by every feature that keeps files.
 */
export const storageServiceRef =
  createServiceRef<StorageService>({ plugin: pluginMetadata, id: "service" });
