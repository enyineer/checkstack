import { pluginMetadata } from "@checkstack/storage-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { RegisteredStorageAdapter } from "./adapter";

// The few shared constants and types an adapter or a feature needs, re-exported
// so they depend on this contract package only (never on storage-common).
export {
  STORAGE_POSTGRES_MAX_OBJECT_BYTES,
  DEFAULT_STORAGE_GC_GRACE_MS,
  type AdapterCapabilities,
  type StorageSizeClass,
} from "@checkstack/storage-common";
export * from "./adapter";
export * from "./errors";
export * from "./service";
export * from "./streams";

/** What an adapter plugin registers its adapter with. */
export interface StorageAdapterExtensionPoint {
  register(adapter: RegisteredStorageAdapter): void;
}

/**
 * Contribute a storage adapter (S3-compatible storage, a local folder,
 * Postgres, ...). Build it with `defineStorageAdapter` and register it from
 * the plugin's `init`; the registration is buffered, so load order does not
 * matter. An adapter plugin depends on this package only, never on
 * `@checkstack/storage-backend`.
 */
export const storageAdapterExtensionPoint =
createExtensionPoint<StorageAdapterExtensionPoint>({
    plugin: pluginMetadata,
    id: "adapter",
    contributions: { register: { ids: "qualified" } },
    description: "Contribute a storage adapter (S3-compatible storage, a local folder, Postgres, ...).",
    since: "1.0.0",
  });
