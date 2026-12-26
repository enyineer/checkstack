import { createRegisteredContext } from "@checkstack/frontend-api";
import { useContext } from "react";
import type { RendererRemote } from "@checkstack/status-page-common";

/**
 * Loads the renderer remotes a published page needs: the lean public remote of
 * every plugin that owns one of the page's widget types (incidents,
 * maintenance, system health, ... and any third-party widget). Resolves once
 * every remote has registered (or failed: its blocks then say that they are not
 * available). The DEFAULT is a no-op: a tree that already has the plugins (the
 * admin app's builder preview, tests) needs nothing loaded. The lean public
 * bundle, which loads no plugins, provides the real implementation.
 */
export type LoadRendererRemotes = (
  remotes: RendererRemote[],
) => void | Promise<void>;

const RendererRemotesContext = createRegisteredContext<LoadRendererRemotes>(
  "status-page-frontend.RendererRemotesContext",
  () => {},
);

export const RendererRemotesProvider = RendererRemotesContext.Provider;

export function useLoadRendererRemotes(): LoadRendererRemotes {
  return useContext(RendererRemotesContext);
}
