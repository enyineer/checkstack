import { useSearchParams } from "react-router";
import {
  mapRead,
  readyData,
  useGlobalScopeOptional,
  usePluginClient,
  type GatedRead,
} from "@checkstack/frontend-api";
import { TriageApi } from "./rpc-contract";
import { resolveEffectiveHomePreferences } from "./home-preferences";

/** The query parameter Home keeps its scope in (shareable links). */
const HOME_SCOPE_PARAM = "scope";

/**
 * The systems Home currently shows: its scope (`?scope=` for this visit, else
 * the saved choice, else the server's default) and the top bar's environment,
 * resolved by the server and already narrowed to what the caller may read.
 *
 * One read per scope, deduplicated by react-query, so every Home section
 * that needs "the systems in view" shares the same request. A guest (who has
 * no Home preferences) gets the server default; a denied or failed read is
 * returned as such, never as an empty list.
 */
export function useHomeScopeSystemIds(): GatedRead<string[]> {
  const [params] = useSearchParams();
  const globalScope = useGlobalScopeOptional();
  const client = usePluginClient(TriageApi);
  const preferences = client.getHomePreferences.useGatedQuery({}, {
    staleTime: 60_000,
  });
  const urlScope = params.get(HOME_SCOPE_PARAM);
  const { scope } = resolveEffectiveHomePreferences({
    saved: readyData(preferences),
    urlScope,
  });
  // Wait for the saved scope: no request in a scope that may change.
  const preferencesPending = preferences.state === "loading" && urlScope === null;
  const read = client.getScopeSystemIds.useGatedQuery(
    { scope, environmentId: globalScope?.environmentId },
    { enabled: !preferencesPending, staleTime: 30_000 },
  );
  return mapRead(read, (data) => data.systemIds);
}
