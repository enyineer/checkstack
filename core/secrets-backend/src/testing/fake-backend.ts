import { Versioned } from "@checkstack/common";
import type {
  SecretBackend,
  SecretBackendConnection,
} from "@checkstack/secrets-backend-api";
import type { SecretMetadata } from "@checkstack/secrets-common";
import { z } from "zod";

/** The plugin id every fake backend is registered under in the unit tests. */
export const TEST_PLUGIN_ID = "test";

/** A fake backend's id, qualified with {@link TEST_PLUGIN_ID} as the registry requires. */
export const testBackendId = (localId: string): string =>
  `${TEST_PLUGIN_ID}.${localId}`;

/**
 * An in-memory {@link SecretBackend} for unit tests. `write: true` is a
 * local-style writable store (and may be the platform default), `write: false`
 * a read-through store (Vault) that implements neither `set` nor `delete`.
 */
export function createFakeSecretBackend({
  localId,
  seed = {},
  write = true,
  isDefault = false,
  connection,
  label = localId,
}: {
  localId: string;
  seed?: Record<string, string>;
  write?: boolean;
  isDefault?: boolean;
  connection?: SecretBackendConnection;
  label?: string;
}): SecretBackend & { store: Map<string, string> } {
  const id = testBackendId(localId);
  const store = new Map<string, string>(Object.entries(seed));
  const metadata = (name: string): SecretMetadata => ({
    id: name,
    name,
    description: null,
    hasValue: true,
    backend: id,
    createdBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return {
    id,
    label,
    config: new Versioned({ version: 1, schema: z.object({}) }),
    capabilities: { write, default: isDefault, versions: false, rotate: false },
    store,
    get: async ({ name }) => {
      const value = store.get(name);
      return value === undefined ? undefined : { value };
    },
    ...(write
      ? {
          set: async ({ name, value }: { name: string; value: string }) => {
            store.set(name, value);
          },
          delete: async ({ name }: { name: string }) => {
            store.delete(name);
          },
        }
      : {}),
    list: async ({ cursor, limit }) => {
      const names = [...store.keys()]
        .toSorted()
        .filter((name) => cursor === undefined || name > cursor);
      const page = names.slice(0, limit);
      return {
        items: page.map((name) => metadata(name)),
        ...(names.length > limit ? { nextCursor: page.at(-1) } : {}),
      };
    },
    ...(connection ? { connection } : {}),
  };
}
