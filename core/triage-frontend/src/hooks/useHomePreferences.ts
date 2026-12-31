import { useRef } from "react";
import { readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { TriageApi } from "@checkstack/triage-common";

/**
 * The signed-in user's saved Home preferences (the triage scope), read from the
 * server. Shared by Home, the sidebar badge and the favicon through one
 * react-query entry, so every surface agrees and a change anywhere (or on
 * another device, after a refetch) reaches all of them.
 *
 * `isLoading` is true only while the answer is on its way (never for an
 * anonymous visitor, who may not read preferences), so callers can render a
 * neutral state instead of a wrong one. A denied or failed read has no
 * preferences: the server then picks the default scope (a neutral fallback).
 */
export function useHomePreferences() {
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const userId = session?.user?.id;
  const client = usePluginClient(TriageApi);
  const query = client.getHomePreferences.useGatedQuery({}, {
    enabled: !!userId,
    // Changes here go through `setHomePreferences`, which invalidates the
    // plugin's queries; the minute lets a change made on another device show
    // up on the next window focus.
    staleTime: 60_000,
    // Home waits for this answer. When it cannot be read there is nothing to
    // wait for: the server picks the default scope and the list still loads.
    retry: false,
  });
  // Trying again after a failure is not "still loading": the callers already
  // went on without the preferences, and must not wait (and hide) again.
  const failed = useRef(false);
  if (query.state === "error") failed.current = true;
  else if (query.state === "ready") failed.current = false;
  return {
    userId,
    preferences: readyData(query),
    isLoading: query.state === "loading" && !failed.current,
  };
}
