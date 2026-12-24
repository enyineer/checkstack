import { useEffect, useState } from "react";
import type { RendererRemote } from "@checkstack/status-page-common";
import { useLoadRendererRemotes } from "./remote-renderers";

/**
 * Loads the lean public remotes a published page names and says when that is
 * done (loaded or failed). Until then a block without a renderer is still
 * loading; afterwards it cannot be shown. Every new read of the page tries a
 * failed remote again.
 *
 * `remotes` is `undefined` while the page itself is loading. A tree that already
 * has its plugins (the signed-in app) is ready right away.
 */
export function useRendererRemotesReady({
  remotes,
  readAt,
}: {
  remotes: RendererRemote[] | undefined;
  /** When the page was read. */
  readAt: number;
}): boolean {
  const loadRendererRemotes = useLoadRendererRemotes();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!remotes) return;
    let active = true;
    void Promise.resolve(loadRendererRemotes(remotes)).finally(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [remotes, readAt, loadRendererRemotes]);
  return ready;
}
