import React, { useRef } from "react";
import { ErrorDetailsProvider } from "@checkstack/ui";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { isPlaceholderApi } from "@checkstack/frontend-api/host";
import { ConnectionNotice } from "../components/ConnectionNotice";

/**
 * Holds the children back until the caller's access facts have arrived. Mounted
 * only under the REAL AccessApi (the placeholder has no hooks to call). While
 * they cannot be loaded the frame says so and the app keeps asking: nobody is
 * treated as signed out because a request failed.
 */
function PrincipalReady({
  fallback,
  children,
}: {
  fallback: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const { loading, principal, failure } = useApi(accessApiRef).useGatePrincipal();
  const arrived = useRef(false);
  if (!loading) arrived.current = true;
  if (!arrived.current) {
    return (
      <>
        {fallback}
        <ConnectionNotice error={failure?.error} onRetry={failure?.retry} />
      </>
    );
  }
  // The raw text of a failure is for the people who run Checkstack.
  return (
    <ErrorDetailsProvider show={principal.isAuthenticated}>{children}</ErrorDetailsProvider>
  );
}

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
 *
 * The shell also waits for every BUNDLED plugin to have registered
 * (`localPluginsLoading`). Each plugin contributes its own nav entries, so a
 * shell mounted earlier showed a sidebar with only "Home" and "Problems" whose
 * remaining entries popped in one by one. Registration of the bundled set
 * takes about a hundred milliseconds after the swap on a fast connection and
 * about half a second on a throttled one, all of it covered by the loader that
 * already draws the same sidebar frame. Runtime remotes (installed plugins
 * loaded one by one over the network) are NOT waited for: they stream in.
 *
 * Finally the shell waits for the caller's access facts (`useGatePrincipal`):
 * the sidebar filters its entries by them, so a shell mounted while the access
 * rules were still being fetched showed only the ungated entries and grew
 * when the answer arrived. The wait latches: once the facts have arrived,
 * later refetches never put the loader back over a working shell.
 */
export function AccessApiReady({
  localPluginsLoading,
  pluginsInitializing,
  fallback,
  children,
}: {
  /** True until every bundled plugin has registered (the nav is final then). */
  localPluginsLoading: boolean;
  /** True until every plugin, runtime remotes included, has registered. */
  pluginsInitializing: boolean;
  /** Shown while the shell is not ready to mount. */
  fallback: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  if (
    localPluginsLoading ||
    (pluginsInitializing && isPlaceholderApi(accessApi))
  ) {
    return <>{fallback}</>;
  }
  // No auth plugin: the placeholder is final and has no facts to wait for.
  if (isPlaceholderApi(accessApi)) return <>{children}</>;
  return <PrincipalReady fallback={fallback}>{children}</PrincipalReady>;
}
