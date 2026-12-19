import type { ReconcilerNetwork } from "../core/voice-backend/src/library/reconciler";

/**
 * A plain download for the container round-trip test, which has no database and
 * so no outbound network settings. The reconciler hashes and size-checks the
 * stream before anything is installed, exactly as with the platform's service.
 */
export function directNetwork({
  fetchFn = fetch,
}: { fetchFn?: typeof fetch } = {}): ReconcilerNetwork {
  return {
    async fetchVerified({ url, signal }) {
      const response = await fetchFn(url, { signal, redirect: "follow" });
      if (!response.ok || !response.body)
        throw new Error(
          `The download server answered ${response.status} for ${url}`,
        );
      return response.body;
    },
  };
}
