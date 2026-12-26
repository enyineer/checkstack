import { useCallback } from "react";
import { useApi, usePluginClient } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import {
  setTimeZonePreference,
  useDensity,
  usePerformance,
  useTimeZonePreference,
  useToast,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import {
  ThemeApi,
  type UiDensity,
  type UiPreferencesUpdate,
} from "@checkstack/theme-common";
import { noteChoice } from "./early-choices";

export interface UseUiPreferencesResult {
  /** Current layout density. */
  density: UiDensity;
  /** The user's "Reduce motion" preference. */
  reduceMotion: boolean;
  /** Display time zone: `local`, `utc` or an IANA zone id. */
  timeZone: string;
  /** Whether the OS asks for reduced motion (forces motion off regardless). */
  prefersReducedMotion: boolean;
  /** Whether changes are saved to the server (signed in) or only cached. */
  isPersisted: boolean;
  /** Whether a save is in flight. */
  isSaving: boolean;
  /** Change one or both preferences. */
  update: (changes: UiPreferencesUpdate) => void;
  setDensity: (density: UiDensity) => void;
  setReduceMotion: (reduceMotion: boolean) => void;
  setTimeZone: (timeZone: string) => void;
}

/**
 * Read and change the user's interface preferences (density, reduce motion, time zone).
 *
 * Changes apply immediately to the local providers (which cache them in
 * localStorage, so the next page load paints without a flash). For a
 * signed-in user they are also saved to the server through
 * `theme.setUiPreferences`, which is the source of truth across devices; a
 * failed save restores the previous values. Anonymous visitors keep the
 * cached value only.
 *
 * Loading the server values on startup is the job of
 * `UiPreferencesSynchronizer`.
 */
export const useUiPreferences = (): UseUiPreferencesResult => {
  const { density, setDensity: applyDensity } = useDensity();
  const {
    reduceMotion,
    prefersReducedMotion,
    setReduceMotion: applyReduceMotion,
  } = usePerformance();
  const timeZone = useTimeZonePreference();
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const themeClient = usePluginClient(ThemeApi);
  const mutation = themeClient.setUiPreferences.useMutation();
  const toast = useToast();
  const isPersisted = !!session?.user;

  const apply = useCallback(
    (changes: UiPreferencesUpdate) => {
      if (changes.density !== undefined) applyDensity(changes.density);
      if (changes.reduceMotion !== undefined) {
        applyReduceMotion(changes.reduceMotion);
      }
      if (changes.timeZone !== undefined) {
        setTimeZonePreference({ preference: changes.timeZone });
      }
    },
    [applyDensity, applyReduceMotion],
  );

  const { mutateAsync } = mutation;
  const update = useCallback(
    (changes: UiPreferencesUpdate) => {
      const previous: UiPreferencesUpdate = {
        density: changes.density === undefined ? undefined : density,
        reduceMotion:
          changes.reduceMotion === undefined ? undefined : reduceMotion,
        timeZone: changes.timeZone === undefined ? undefined : timeZone,
      };
      apply(changes);
      if (!isPersisted) return;
      for (const field of ["density", "reduceMotion", "timeZone"] as const) {
        if (changes[field] !== undefined) noteChoice({ field });
      }
      mutateAsync(changes).catch((error: unknown) => {
        toast.error(
          extractErrorMessage(error, "Could not save the interface preferences"),
        );
        apply(previous);
      });
    },
    [apply, density, reduceMotion, timeZone, isPersisted, mutateAsync, toast],
  );

  const setDensity = useCallback(
    (next: UiDensity) => update({ density: next }),
    [update],
  );
  const setReduceMotion = useCallback(
    (next: boolean) => update({ reduceMotion: next }),
    [update],
  );

  const setTimeZone = useCallback(
    (next: string) => update({ timeZone: next }),
    [update],
  );

  return {
    density,
    timeZone,
    reduceMotion,
    prefersReducedMotion,
    isPersisted,
    isSaving: mutation.isPending,
    update,
    setDensity,
    setReduceMotion,
    setTimeZone,
  };
};
