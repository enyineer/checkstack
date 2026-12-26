import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import type { EnabledAuthStrategy } from "../api";

export interface UseEnabledStrategiesResult {
  strategies: EnabledAuthStrategy[];
  loading: boolean;
  error?: Error;
  /** Asks again after a failure. */
  retry: () => void;
}

export const useEnabledStrategies = (): UseEnabledStrategiesResult => {
  const authClient = usePluginClient(AuthApi);

  const read = authClient.getEnabledStrategies.useGatedQuery({});

  return {
    // Ready rows only; `error` carries a failed read so a page never shows
    // "no sign-in methods" for a backend it could not reach.
    strategies: (read.state === "ready" ? read.data : []) as EnabledAuthStrategy[],
    loading: read.state === "loading",
    error: read.state === "error" ? read.error : undefined,
    retry: () => void read.refetch(),
  };
};
