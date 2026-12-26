import { createOwnedRegistry } from "@checkstack/backend-api";
import { resolveText } from "@checkstack/common";
import type { RegisteredStorageAdapter } from "@checkstack/storage-backend-api";
import {
  STORAGE_SIZE_CLASSES,
  type StorageSizeClass,
} from "@checkstack/storage-common";

/**
 * Every adapter the installed adapter plugins registered, by id. Built on
 * `createOwnedRegistry`: ids are verified to carry the contributing plugin's
 * namespace (`storage-s3.s3`), a duplicate id throws naming both plugins, an
 * uninstalled plugin's adapter is removed, and `onRemoved` lets the caller drop
 * the connection it holds for it.
 */
export interface AdapterRegistry {
  register(args: {
    adapter: RegisteredStorageAdapter;
    /** The contributing plugin. */
    owner: { pluginId: string };
  }): void;
  get(id: string): RegisteredStorageAdapter | undefined;
  list(): RegisteredStorageAdapter[];
  /**
   * The adapter that declares `capabilities.defaultFor` for `sizeClass`: where
   * the class stores until an administrator chooses another adapter.
   */
  defaultFor(args: {
    sizeClass: StorageSizeClass;
  }): RegisteredStorageAdapter | undefined;
}

export function createAdapterRegistry({
  onRemoved,
}: {
  /** Runs for an adapter removed because its plugin was uninstalled. */
  onRemoved?: (args: { adapterId: string }) => void;
} = {}): AdapterRegistry {
  const adapters = createOwnedRegistry<RegisteredStorageAdapter>({
    name: "storage.adapter",
    idMode: "verify",
    validate: ({ definition, id, owner }) => {
      const label = resolveText(definition.label);
      for (const sizeClass of definition.capabilities.defaultFor) {
        if (!STORAGE_SIZE_CLASSES.includes(sizeClass)) {
          throw new Error(
            `Plugin '${owner.pluginId}': storage adapter "${id}" declares defaultFor "${sizeClass}", which is not a size class.`,
          );
        }
        if (!definition.sizeClasses.includes(sizeClass)) {
          throw new Error(
            `Plugin '${owner.pluginId}': storage adapter "${id}" (${label}) is the default for ${sizeClass} files but cannot hold them.`,
          );
        }
        const existing = adapters
          .entries()
          .find((entry) =>
            entry.definition.capabilities.defaultFor.includes(sizeClass),
          );
        if (existing) {
          throw new Error(
            `Plugin '${owner.pluginId}': storage adapter "${id}" is declared the default for ${sizeClass} files, ` +
              `but plugin '${existing.ownerPluginId}' already registered the default "${existing.id}". ` +
              `Only one adapter may be the default of a size class.`,
          );
        }
      }
    },
    onRemoved: ({ id }) => onRemoved?.({ adapterId: id }),
  });
  return {
    register({ adapter, owner }) {
      adapters.register({ owner, definition: adapter });
    },
    get: (id) => adapters.get(id),
    list: () => adapters.list().toSorted((a, b) => a.id.localeCompare(b.id)),
    defaultFor: ({ sizeClass }) =>
      adapters
        .list()
        .find((adapter) => adapter.capabilities.defaultFor.includes(sizeClass)),
  };
}
