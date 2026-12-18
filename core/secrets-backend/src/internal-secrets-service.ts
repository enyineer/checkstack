export { type InternalSecretsService } from "@checkstack/backend-api";
import { type InternalSecretsService } from "@checkstack/backend-api";
import { internalSecretName } from "@checkstack/secrets-common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";

export function createInternalSecretsService({
  getDefaultBackend,
}: {
  /** Resolve the default (always-writable) backend. Throws if unavailable. */
  getDefaultBackend: () => SecretBackend;
}): InternalSecretsService {
  return {
    async set({ parts, value }) {
      const backend = getDefaultBackend();
      if (!backend.set) {
        throw new Error("The default secret backend does not support writes.");
      }
      await backend.set({ name: internalSecretName(...parts), value });
    },

    async get({ parts }) {
      const backend = getDefaultBackend();
      const secret = await backend.get({ name: internalSecretName(...parts) });
      return secret?.value;
    },

    async delete({ parts }) {
      const backend = getDefaultBackend();
      if (backend.delete) {
        await backend.delete({ name: internalSecretName(...parts) });
      }
    },
  };
}
