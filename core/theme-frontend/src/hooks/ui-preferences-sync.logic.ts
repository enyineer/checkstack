import {
  UiDensitySchema,
  type GetUiPreferencesOutput,
  type UiDensity,
  type UiPreferences,
  type UiPreferencesUpdate,
} from "@checkstack/theme-common";

/**
 * localStorage flag set once this browser's cached preferences have been
 * reconciled with the server. After that the server is the only source of
 * truth, so a cached value is never imported again (e.g. into another user's
 * account on a shared browser).
 */
export const UI_PREFERENCES_IMPORTED_KEY = "checkstack-ui-preferences-imported";

/** Explicit values found in the localStorage cache (undefined = none). */
export interface CachedUiPreferences {
  density?: UiDensity;
  reduceMotion?: boolean;
}

/** Parse the raw cache entries; absent or malformed values are undefined. */
export const parseCachedUiPreferences = ({
  density,
  reduceMotion,
}: {
  density: string | null | undefined;
  reduceMotion: string | null | undefined;
}): CachedUiPreferences => {
  const parsedDensity = UiDensitySchema.safeParse(density);
  return {
    density: parsedDensity.success ? parsedDensity.data : undefined,
    reduceMotion:
      reduceMotion === "true"
        ? true
        : reduceMotion === "false"
          ? false
          : undefined,
  };
};

export interface UiPreferencesSyncPlan {
  /** The values the local providers must show now. */
  apply: UiPreferences;
  /** A one-time import of cached values the server should store, if any. */
  importToServer?: UiPreferencesUpdate;
}

/**
 * Decide how to reconcile the server's preferences with this browser's cache
 * when a signed-in user's preferences load.
 *
 * - The server has saved preferences, or this browser already imported once:
 *   the server wins and its values are applied locally.
 * - Otherwise (first load after the preferences moved to the server): cached
 *   values that differ from the server defaults are imported, so the user
 *   keeps the density / reduce-motion choice they made before.
 */
export const planUiPreferencesSync = ({
  server,
  cached,
  alreadyImported,
}: {
  server: GetUiPreferencesOutput;
  cached: CachedUiPreferences;
  alreadyImported: boolean;
}): UiPreferencesSyncPlan => {
  const serverValues: UiPreferences = {
    density: server.density,
    reduceMotion: server.reduceMotion,
    // Always the server's: the time zone has no pre-server cache to import.
    timeZone: server.timeZone,
  };
  if (server.saved || alreadyImported) return { apply: serverValues };

  const importToServer: UiPreferencesUpdate = {};
  if (cached.density !== undefined && cached.density !== server.density) {
    importToServer.density = cached.density;
  }
  if (
    cached.reduceMotion !== undefined &&
    cached.reduceMotion !== server.reduceMotion
  ) {
    importToServer.reduceMotion = cached.reduceMotion;
  }

  if (
    importToServer.density === undefined &&
    importToServer.reduceMotion === undefined
  ) {
    return { apply: serverValues };
  }
  return { apply: { ...serverValues, ...importToServer }, importToServer };
};
