import { useEffect, useRef } from "react";
import { readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import {
  DENSITY_STORAGE_KEY,
  REDUCE_MOTION_STORAGE_KEY,
  setTimeZonePreference,
  useDensity,
  usePerformance,
} from "@checkstack/ui";
import { ThemeApi } from "@checkstack/theme-common";
import {
  parseCachedUiPreferences,
  planUiPreferencesSync,
  UI_PREFERENCES_IMPORTED_KEY,
} from "../hooks/ui-preferences-sync.logic";
import { wasChosen } from "../hooks/early-choices";

/**
 * Headless component that loads a signed-in user's interface preferences
 * (density, reduce motion, time zone) from the server and applies them to the local
 * providers once per sign-in.
 *
 * On the first load after the preferences moved to the server, values this
 * browser cached in localStorage are imported once (see
 * `planUiPreferencesSync`). From then on the server is the source of truth and
 * localStorage is only a first-paint cache. Anonymous visitors keep the cached
 * values.
 */
export const UiPreferencesSynchronizer = () => {
  const authApi = useApi(authApiRef);
  const themeClient = usePluginClient(ThemeApi);
  const { data: session, isPending } = authApi.useSession();
  const { setDensity } = useDensity();
  const { setReduceMotion } = usePerformance();
  const importMutation = themeClient.setUiPreferences.useMutation();

  const syncedUserIdRef = useRef<string | undefined>(undefined);
  const userId = session?.user?.id;

  // Applied once when ready; until then (or on a failed read) the cached
  // first-paint values stay in effect.
  const server = readyData(
    themeClient.getUiPreferences.useGatedQuery(undefined, {
      enabled: !!userId && !isPending,
      staleTime: Infinity,
    }),
  );

  const { mutate: importToServer } = importMutation;

  useEffect(() => {
    if (!userId) {
      syncedUserIdRef.current = undefined;
      return;
    }
    if (!server || syncedUserIdRef.current === userId) return;
    syncedUserIdRef.current = userId;

    const storage = globalThis.localStorage;
    const plan = planUiPreferencesSync({
      server,
      cached: parseCachedUiPreferences({
        density: storage?.getItem(DENSITY_STORAGE_KEY),
        reduceMotion: storage?.getItem(REDUCE_MOTION_STORAGE_KEY),
      }),
      alreadyImported: storage?.getItem(UI_PREFERENCES_IMPORTED_KEY) === "true",
    });
    storage?.setItem(UI_PREFERENCES_IMPORTED_KEY, "true");

    if (!wasChosen({ field: "density" })) setDensity(plan.apply.density);
    if (!wasChosen({ field: "reduceMotion" })) {
      setReduceMotion(plan.apply.reduceMotion);
    }
    if (!wasChosen({ field: "timeZone" })) {
      setTimeZonePreference({ preference: plan.apply.timeZone });
    }
    if (plan.importToServer) importToServer(plan.importToServer);
    // The ref guard applies the server values once per sign-in, so a new
    // setter identity on re-render never re-applies (and never clobbers a
    // change the user made since).
  }, [userId, server, importToServer, setDensity, setReduceMotion]);

  return <></>;
};
