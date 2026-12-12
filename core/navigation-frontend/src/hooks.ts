import { useMemo, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import {
  type AppRoute,
  matchRouteId,
  pluginRegistry,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { NavigationApi, type NavTarget } from "@checkstack/navigation-common";
import { targetForPage } from "./nav-target.logic";

const subscribe = (onChange: () => void) => pluginRegistry.subscribe(onChange);
const getRoutes = () => pluginRegistry.getAllRoutes();

/** Registered routes, re-read when plugins (un)register. */
export function useRoutes(): AppRoute[] {
  return useSyncExternalStore(subscribe, getRoutes);
}

/** Whether a user is signed in (starred / recent are per user). */
export function useSignedIn(): boolean {
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  return session?.user !== undefined;
}

/** The star / recent target of the current page, if it opts in. */
export function useCurrentTarget(): NavTarget | undefined {
  const { pathname, search } = useLocation();
  const routes = useRoutes();
  return useMemo(() => {
    const match = matchRouteId({ pathname, routes });
    const route = match
      ? routes.find((candidate) => candidate.id === match.routeId)
      : undefined;
    return targetForPage({ route, params: match?.params ?? {}, search });
  }, [pathname, search, routes]);
}

/** The user's starred items (empty while signed out). */
export function useStarred() {
  const signedIn = useSignedIn();
  const client = usePluginClient(NavigationApi);
  const query = client.listStarred.useGatedQuery(undefined, { enabled: signedIn });
  // Personal shortcuts, not a status: a failed read just shows none.
  return { items: signedIn ? (readyData(query) ?? []) : [], signedIn };
}

/** The user's recently visited items, newest first (empty while signed out). */
export function useRecent() {
  const signedIn = useSignedIn();
  const client = usePluginClient(NavigationApi);
  const query = client.listRecent.useGatedQuery(undefined, { enabled: signedIn });
  // Personal shortcuts, not a status: a failed read just shows none.
  return { items: signedIn ? (readyData(query) ?? []) : [], signedIn };
}
