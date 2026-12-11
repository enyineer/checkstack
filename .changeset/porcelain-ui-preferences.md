---
"@checkstack/theme-common": minor
"@checkstack/theme-backend": minor
"@checkstack/theme-frontend": minor
"@checkstack/ui": minor
---

Server-stored interface preferences: layout density and "Reduce motion".

- `theme-common`: new `getUiPreferences` / `setUiPreferences` procedures (user-scoped like `getTheme` / `setTheme`, both exposed to the AI assistant and MCP as read / write tools). The preferences are `{ density: "comfortable" | "compact", reduceMotion: boolean }`; `setUiPreferences` takes a partial update and returns the resolved values, and `getUiPreferences` also reports `saved` (false = defaults). New exports: `UiPreferencesSchema`, `UiPreferencesUpdateSchema`, `UiDensitySchema`, `DEFAULT_UI_PREFERENCES`, `resolveStoredUiPreferences`.
- `theme-backend`: the `user_theme_preference` table gains nullable `density` and `reduce_motion` columns (migration `0001`). NULL means "never saved" and resolves to the default. Rows are removed with the user as before.
- `theme-frontend`: new `useUiPreferences()` hook (apply locally at once, save to the server for signed-in users, revert on a failed save) and a headless `UiPreferencesSynchronizer` that applies the server values once per sign-in. On the first load it imports this browser's existing localStorage density / low-power values once, then the server is the source of truth and localStorage is only a first-paint cache. The user-menu and navbar toggles now use the hook; the "Low Power Mode" toggle is renamed **Reduce motion**.
- `ui`: `PerformanceProvider` gains `reduceMotion`, `prefersReducedMotion` and `setReduceMotion`, reads its cache synchronously (no first-paint flash) and exports `REDUCE_MOTION_STORAGE_KEY`, `parseStoredReduceMotion` and `resolveIsLowPower`. `isLowPower` keeps its name and is true when Reduce motion is on OR `prefers-reduced-motion: reduce` matches. `DensityProvider` exports `DENSITY_STORAGE_KEY`, `densitySchema` and `resolveDensity`.

Upgrade notes (not a breaking change to any package API):
- The automatic FPS probe in `PerformanceProvider` is removed. Devices are no longer switched to low-power mode automatically (and the "Low power mode was automatically activated" toast is gone); motion is reduced only when the user turns on Reduce motion or the OS asks for it. Existing localStorage values (including ones the probe wrote) are kept and imported once for signed-in users.
- `PerformanceProvider` no longer uses `useToast`, so it no longer needs to sit inside a `ToastProvider`.
- `manualLowPower`, `toggleManualLowPower` and the new `setManualLowPower` on `usePerformance()` are deprecated aliases of `reduceMotion` / `setReduceMotion`. They change only the local value; use `useUiPreferences()` from `@checkstack/theme-frontend` to save the preference for a signed-in user.
- For signed-in users, density and Reduce motion now come from the server and override the browser's cached value after load.

State and scale:

1. Where does the state live? In Postgres, `user_theme_preference.density` / `reduce_motion`, one row per user (the same row as the theme). localStorage holds only a first-paint cache plus a one-time import flag.
2. Does a read return the same answer on every pod? Yes: `getUiPreferences` reads the shared table directly, with no pod-local cache.
3. Is it duplicated? The localStorage copy is a cache that the server value overwrites on every sign-in; the only write path to the source of truth is `setUiPreferences`.
