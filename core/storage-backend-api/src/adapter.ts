import type { RegistryDefinition, Text } from "@checkstack/common";
import type {
  AdapterCapabilities,
  StorageSizeClass,
} from "@checkstack/storage-common";

/** What the adapter reports about one stored object. */
export interface StorageObjectStat {
  size: number;
  contentType?: string;
}

/** A stored object being read: the bytes stream, never a buffer. */
export interface StorageReadResult extends StorageObjectStat {
  stream: ReadableStream<Uint8Array>;
}

/** A byte range of an object (both ends inclusive, like an HTTP range). */
export interface StorageByteRange {
  start: number;
  /** Last byte to read; to the end of the object when omitted. */
  endInclusive?: number;
}

/** One entry of an adapter listing. */
export interface StorageListEntry {
  sha256: string;
  size: number;
}

/**
 * A connected adapter: the operations on one set of settings. Content
 * addressed: an object is `(namespace, sha256)`. Everything streams; no method
 * holds a whole object in memory.
 */
export interface StorageBackend {
  /**
   * Store `body` as `(namespace, sha256)`. MUST verify while writing: hash the
   * bytes, compare size and SHA-256 BEFORE the object becomes visible, discard
   * everything written (temp file, upload parts) and throw
   * `StorageIntegrityError` on a mismatch. Idempotent: storing an object that
   * exists is a no-op. Use `Sha256Accumulator` from this package.
   */
  put(args: {
    namespace: string;
    sha256: string;
    size: number;
    contentType: string;
    body: ReadableStream<Uint8Array>;
  }): Promise<void>;

  /** The object's bytes (optionally a range), or `undefined` when it does not exist. */
  get(args: {
    namespace: string;
    sha256: string;
    range?: StorageByteRange;
  }): Promise<StorageReadResult | undefined>;

  /** Size and content type, or `undefined` when the object does not exist. */
  head(args: {
    namespace: string;
    sha256: string;
  }): Promise<StorageObjectStat | undefined>;

  /** Remove the object. Idempotent: a missing object is not an error. */
  delete(args: { namespace: string; sha256: string }): Promise<void>;

  /** One page of the namespace's objects. `nextCursor` is absent on the last page. */
  list(args: {
    namespace: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: StorageListEntry[]; nextCursor?: string }>;

  /**
   * Pod-visibility markers, only for an adapter whose `sharedAcrossPods` is
   * `verify` (a local folder): each pod writes its own marker into the shared
   * location and lists the markers it can see, so the platform can tell whether
   * every pod reaches the same files.
   */
  markers?: {
    write(args: { podId: string }): Promise<void>;
    list(): Promise<{ podId: string; writtenAt: Date }[]>;
    remove(args: { podId: string }): Promise<void>;
  };

  /**
   * Release what the connection holds (an HTTP agent, a pool, a timer). The
   * platform keeps a connected backend while the adapter's saved settings are
   * unchanged and calls `close()` when the settings change or the adapter's
   * plugin is uninstalled. Let operations that already started finish.
   */
  close?(): Promise<void> | void;
}

/**
 * The registry fields an adapter shares with every other registry entry. An
 * adapter keeps its own structured `capabilities` (the flat
 * `RegistryDefinition.capabilities` record cannot hold `defaultFor`), and its
 * `description` is required because the library shows it.
 */
type AdapterRegistryFields<TConfig> = Omit<
  RegistryDefinition<TConfig>,
  "capabilities" | "description"
>;

/**
 * An adapter as a plugin declares it: a {@link RegistryDefinition} whose
 * `config` is the adapter's settings as a `Versioned` (mark credentials with
 * `secret()` so they are stored encrypted and never returned to a browser).
 * Build it with {@link defineStorageAdapter}.
 *
 * `id` is PERSISTED (every stored object, the saved settings and the class
 * selection name it) and qualified with the contributing plugin:
 * `<pluginId>.<localId>`, e.g. `storage-s3.s3`. Bump `config.version` and add a
 * migration whenever the settings shape changes: stored settings are read
 * through it.
 */
export interface StorageAdapter<
  TConfig extends Record<string, unknown>,
> extends AdapterRegistryFields<TConfig> {
  /** One or two sentences: what it is. */
  description: Text;
  /** The size classes it may hold (the Postgres adapter: only `small`). */
  sizeClasses: readonly StorageSizeClass[];
  /**
   * What it can do. `defaultFor` names the size classes it is the platform
   * default for until an administrator chooses another adapter.
   */
  capabilities: AdapterCapabilities;
  /** What it needs from the environment, one line each (shown in the library). */
  requirements: readonly Text[];
  pros: readonly Text[];
  cons: readonly Text[];
  /**
   * Connect with validated settings. May be async (fetch a credential, resolve
   * a token). The platform keeps the connection while the saved settings are
   * unchanged and calls `StorageBackend.close()` when it lets go of it, so build
   * a client here but do not do more than connecting.
   */
  connect(args: { config: TConfig }): StorageBackend | Promise<StorageBackend>;
}

declare const registeredAdapter: unique symbol;

/**
 * An adapter with its settings type erased, as the registry holds it. Only
 * {@link defineStorageAdapter} produces one (the brand cannot be written by
 * hand), so every registered adapter has been through the same validation.
 */
export interface RegisteredStorageAdapter extends AdapterRegistryFields<
  Record<string, unknown>
> {
  readonly [registeredAdapter]: true;
  description: Text;
  sizeClasses: readonly StorageSizeClass[];
  capabilities: AdapterCapabilities;
  requirements: readonly Text[];
  pros: readonly Text[];
  cons: readonly Text[];
  /** Validates `config` against the adapter's schema, then connects. */
  connect(args: { config: unknown }): Promise<StorageBackend>;
}

/**
 * Erase an adapter's settings type for the registry. The returned adapter
 * validates the settings with the adapter's own schema on every connect, so the
 * erased `connect` can never run on a shape the adapter did not declare.
 */
export function defineStorageAdapter<TConfig extends Record<string, unknown>>({
  adapter,
}: {
  adapter: StorageAdapter<TConfig>;
}): RegisteredStorageAdapter {
  const { connect, ...fields } = adapter;
  const registered = {
    ...fields,
    async connect({ config }: { config: unknown }): Promise<StorageBackend> {
      return connect({ config: adapter.config.validate(config) });
    },
  };
  // The brand is a type-only marker: it exists so a plain object cannot be
  // registered, and this is the one place that produces it.
  return registered as unknown as RegisteredStorageAdapter;
}
