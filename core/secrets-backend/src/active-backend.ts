import type { SecretBackendRegistry } from "./secret-backend-registry";
import type { SecretStore } from "./secret-resolver";
import { isInternalSecretName } from "@checkstack/secrets-common";

const assertReferenceable = (name: string): void => {
  if (isInternalSecretName(name)) {
    throw new Error(`Secret not found: ${name}`);
  }
};

/**
 * Build a {@link SecretStore} that resolves each name through whichever
 * backend is currently active. Routing is dynamic: switching the active
 * backend (e.g. local → vault) immediately changes where values resolve
 * from, with no other plumbing change. Throws on a missing secret so a
 * required reference fails clearly.
 *
 * A reserved platform name counts as missing. Every name that arrives here was
 * typed into some configuration; the platform reads its own secrets through the
 * internal secrets service, which does not use this store.
 */
export function createActiveBackendStore({
  backends,
  getActiveBackendId,
}: {
  backends: SecretBackendRegistry;
  getActiveBackendId: () => Promise<string>;
}): SecretStore {
  return {
    resolve: async (name: string): Promise<string> => {
      assertReferenceable(name);
      const backend = backends.get(await getActiveBackendId());
      const secret = await backend.get({ name });
      if (secret === undefined) {
        throw new Error(`Secret not found: ${name}`);
      }
      return secret.value;
    },

    resolveMany: async (names: string[]): Promise<Map<string, string>> => {
      const distinct = [...new Set(names)];
      const resolved = new Map<string, string>();
      if (distinct.length === 0) {
        return resolved;
      }
      for (const name of distinct) assertReferenceable(name);
      // Resolve the active backend id ONCE for the whole batch. The id
      // read goes through the config store (a DB read), so doing it per
      // name — as a `resolve` loop would — is the redundant N+1 this path
      // removes. The per-name `backend.get` fetch is inherent.
      const backend = backends.get(await getActiveBackendId());
      for (const name of distinct) {
        const secret = await backend.get({ name });
        if (secret === undefined) {
          throw new Error(`Secret not found: ${name}`);
        }
        resolved.set(name, secret.value);
      }
      return resolved;
    },
  };
}
