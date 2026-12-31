import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { SecretsApi } from "@checkstack/secrets-common";

/**
 * Fetch the available secret NAMES (never values) for the `${{ secrets.* }}`
 * autocomplete in secret -> env mapping editors.
 *
 * Pass the result to `DynamicForm`'s `secretNames` prop so an
 * `x-secret-env` field offers name suggestions. Returns `[]` until loaded
 * (or when the read failed or is denied: suggestions are optional, the field
 * still accepts any name) so callers can pass it unconditionally.
 */
export function useSecretNames(): {
  secretNames: string[];
  isLoading: boolean;
  /** False while loading, denied or failed: an empty list then says nothing. */
  loaded: boolean;
} {
  const client = usePluginClient(SecretsApi);
  // Gated: a caller without secret read (e.g. a team-scoped script author with
  // no role) gets no suggestions instead of a guaranteed 403.
  const query = client.listSecretNames.useGatedQuery(undefined, {
    // Names change rarely; cache generously.
    staleTime: 60 * 1000,
  });
  return {
    secretNames: readyData(query) ?? [],
    isLoading: query.state === "loading",
    loaded: query.state === "ready",
  };
}
