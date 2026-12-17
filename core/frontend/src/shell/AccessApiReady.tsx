import React from "react";
import { accessApiRef, isPlaceholderApi, useApi } from "@checkstack/frontend-api";

/**
 * Holds the app shell back until the real AccessApi has replaced the host's
 * hook-free placeholder (or plugin loading has finished without one).
 *
 * `PlaceholderApiBoundary` remounts everything below it when the auth plugin
 * swaps the placeholder for the real implementation (their hook counts differ,
 * so nothing may render across the swap). If the shell chrome were already
 * mounted at that moment, the swap would discard ALL of its local state: an
 * open command palette, the sidebar's expanded groups, an unsaved form. The
 * swap lands at a timing-dependent moment while the ~40 frontend plugins are
 * still registering, so a click right after page load raced it (the palette
 * opened, then vanished; vite 8.4's different chunk timing made it frequent).
 *
 * Mounting the shell only after the swap makes the boundary's remount cost
 * nothing: there is no chrome to remount, only this fallback. When no auth
 * plugin is installed the placeholder is the final AccessApi, so the gate
 * opens as soon as plugin loading has finished.
 */
export function AccessApiReady({
  pluginsInitializing,
  fallback,
  children,
}: {
  /** True until every plugin has registered. */
  pluginsInitializing: boolean;
  /** Shown while the placeholder AccessApi is still in place. */
  fallback: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  if (pluginsInitializing && isPlaceholderApi(accessApi)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
