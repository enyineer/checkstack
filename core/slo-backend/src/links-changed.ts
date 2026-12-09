/**
 * Wiring for the team-access inheritance edge's `linksChanged` notification.
 *
 * The SLO service is constructed in several places (router, GitOps, entity read
 * path, system-deletion cleanup), and every one of them can change an
 * objective -> system link. Rather than threading the registry through each
 * constructor, `index.ts` installs ONE hook here at init and the service calls
 * {@link notifyLinksChanged} after every committed link change (objective
 * created, deleted, or removed with its system). The hook only references the
 * shared registry; it holds no state of its own, so every pod behaves
 * identically.
 */
let hook: (() => Promise<void>) | undefined;

/** Install (or clear, with `undefined`) the link-change hook. */
export function setLinksChangedHook(
  next: (() => Promise<void>) | undefined,
): void {
  hook = next;
}

/** Announce a committed link change. A failing hook never fails the write. */
export async function notifyLinksChanged(): Promise<void> {
  try {
    await hook?.();
  } catch {
    // The registry already swallows listener errors; this guards the hook
    // itself. The derived caches expire on their TTL regardless.
  }
}
