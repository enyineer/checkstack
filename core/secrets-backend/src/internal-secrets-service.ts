import type { InternalSecretsService } from "@checkstack/backend-api";
import { internalSecretName } from "@checkstack/secrets-common";
import type { SecretBackend } from "./secret-backend";

export type { InternalSecretsService } from "@checkstack/backend-api";

export function createInternalSecretsService({
  getLocalBackend,
}: {
  /** Resolve the local (always-writable) backend. Throws if unavailable. */
  getLocalBackend: () => SecretBackend;
}): InternalSecretsService {
  return {
    async set({ parts, value }) {
      const backend = getLocalBackend();
      if (!backend.set) {
        throw new Error("Local secret backend does not support writes.");
      }
      await backend.set({ name: internalSecretName(...parts), value });
    },

    async get({ parts }) {
      const backend = getLocalBackend();
      return backend.get({ name: internalSecretName(...parts) });
    },

    async delete({ parts }) {
      const backend = getLocalBackend();
      if (backend.delete) {
        await backend.delete({ name: internalSecretName(...parts) });
      }
    },
  };
}
