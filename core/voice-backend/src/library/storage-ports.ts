import type { StorageService } from "@checkstack/storage-backend-api";
import type { StoragePort } from "./library-service";
import { VOICE_SPEECH_NAMESPACE, type ReconcilerStorage } from "./reconciler";

type Storage = Pick<
  StorageService,
  "getNamespaceState" | "has" | "get" | "put"
>;

/**
 * The storage platform as the reconciler uses it: the `voice-speech` namespace
 * of large objects. The app and the init-container prefetch build it the same
 * way, so both pull from (and fill) the same shared store.
 */
export function createReconcilerStorage({
  storage,
}: {
  storage: Storage;
}): ReconcilerStorage {
  return {
    isReady: async () => {
      const namespace = await storage.getNamespaceState({
        namespace: VOICE_SPEECH_NAMESPACE,
      });
      return namespace.state === "ready";
    },
    has: ({ sha256 }) =>
      storage.has({ namespace: VOICE_SPEECH_NAMESPACE, sha256 }),
    get: async ({ sha256 }) => {
      const stored = await storage.get({
        namespace: VOICE_SPEECH_NAMESPACE,
        sha256,
      });
      return stored?.stream;
    },
    put: async ({ sha256, size, body }) => {
      await storage.put({
        namespace: VOICE_SPEECH_NAMESPACE,
        sha256,
        size,
        body,
      });
    },
  };
}

/** What the library service (status, upload) needs of the same namespace. */
export function createLibraryStoragePort({
  storage,
}: {
  storage: Storage;
}): StoragePort {
  return {
    has: ({ sha256 }) =>
      storage.has({ namespace: VOICE_SPEECH_NAMESPACE, sha256 }),
    put: async ({ sha256, size, body }) => {
      await storage.put({
        namespace: VOICE_SPEECH_NAMESPACE,
        sha256,
        size,
        body,
      });
    },
    state: async () => {
      try {
        const state = await storage.getNamespaceState({
          namespace: VOICE_SPEECH_NAMESPACE,
        });
        return state.state === "ready"
          ? { state: "ready" as const }
          : { state: "unconfigured" as const, message: state.message };
      } catch (error) {
        return { state: "unavailable" as const, message: String(error) };
      }
    },
  };
}
