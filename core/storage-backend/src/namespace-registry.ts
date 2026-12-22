import { createOwnedRegistry } from "@checkstack/backend-api";
import type { StorageNamespaceDefinition } from "@checkstack/storage-backend-api";
import { StorageNamespaceIdSchema } from "@checkstack/storage-common";

/**
 * The namespaces features declared on THIS pod. A namespace is code (the same
 * on every pod), never state: what it stores lives in the object index.
 *
 * Built on `createOwnedRegistry`, so a namespace belongs to the plugin that
 * registered it: registering the same id twice throws naming both plugins, and
 * an uninstalled plugin's namespaces are removed. The id is PERSISTED (the index
 * and every adapter's files or keys name it), so it is never rewritten with the
 * plugin id; it is verified instead: it must be the registering plugin's id or
 * start with `<pluginId>-` (`script-packages`, `voice-speech`).
 */
export interface NamespaceRegistry {
  register(args: {
    definition: StorageNamespaceDefinition;
    /** The registering plugin. */
    owner: { pluginId: string };
  }): void;
  get(id: string): StorageNamespaceDefinition | undefined;
  list(): StorageNamespaceDefinition[];
  /** The plugin that registered `id`, for the Storage page and error messages. */
  ownerOf(id: string): string | undefined;
}

/** Whether `namespaceId` is in `pluginId`'s own namespace (`voice` -> `voice`, `voice-speech`). */
export function isNamespaceOwnedBy({
  namespaceId,
  pluginId,
}: {
  namespaceId: string;
  pluginId: string;
}): boolean {
  return namespaceId === pluginId || namespaceId.startsWith(`${pluginId}-`);
}

export function createNamespaceRegistry(): NamespaceRegistry {
  const namespaces = createOwnedRegistry<StorageNamespaceDefinition>({
    name: "storage.namespace",
    idMode: "global", notNamespaced: "a namespace is a folder name, checked against the plugin in validate",
    validate: ({ id, owner }) => {
      StorageNamespaceIdSchema.parse(id);
      if (!isNamespaceOwnedBy({ namespaceId: id, pluginId: owner.pluginId })) {
        throw new Error(
          `Plugin '${owner.pluginId}': storage namespace "${id}" must be "${owner.pluginId}" or start with ` +
            `"${owner.pluginId}-". A plugin can only register its own namespaces.`,
        );
      }
    },
  });
  return {
    register({ definition, owner }) {
      namespaces.register({ owner, definition });
    },
    get: (id) => namespaces.get(id),
    list: () => namespaces.list().toSorted((a, b) => a.id.localeCompare(b.id)),
    ownerOf: (id) => namespaces.getEntry(id)?.ownerPluginId,
  };
}
