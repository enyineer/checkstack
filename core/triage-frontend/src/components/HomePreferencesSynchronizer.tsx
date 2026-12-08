import { useEffect, useRef } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  HOME_PREFERENCES_IMPORTED_KEY,
  LEGACY_HOME_SCOPE_STORAGE_KEY,
  LEGACY_HOME_VIEW_STORAGE_KEY,
  TriageApi,
  planHomePreferencesImport,
} from "@checkstack/triage-common";
import { useHomePreferences } from "../hooks/useHomePreferences";

/**
 * Headless component (mounted once by the shell) that moves this browser's
 * old Home choices (view and scope in localStorage) to the server, once per
 * browser, and only when the signed-in user has nothing saved yet. From then
 * on the server is the only source of truth: the legacy keys are removed and
 * never read again.
 */
export const HomePreferencesSynchronizer = () => {
  const { userId, preferences } = useHomePreferences();
  const client = usePluginClient(TriageApi);
  const { mutate: save } = client.setHomePreferences.useMutation();
  const handledUserRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!userId) {
      handledUserRef.current = undefined;
      return;
    }
    if (!preferences || handledUserRef.current === userId) return;
    handledUserRef.current = userId;

    const storage = globalThis.localStorage;
    if (!storage) return;
    const plan = planHomePreferencesImport({
      server: preferences,
      legacyView: storage.getItem(LEGACY_HOME_VIEW_STORAGE_KEY),
      legacyScope: storage.getItem(LEGACY_HOME_SCOPE_STORAGE_KEY),
      alreadyImported: storage.getItem(HOME_PREFERENCES_IMPORTED_KEY) === "true",
    });
    storage.setItem(HOME_PREFERENCES_IMPORTED_KEY, "true");
    storage.removeItem(LEGACY_HOME_VIEW_STORAGE_KEY);
    storage.removeItem(LEGACY_HOME_SCOPE_STORAGE_KEY);
    if (plan) save(plan);
  }, [userId, preferences, save]);

  return <></>;
};
