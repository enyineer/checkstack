import { createLateBoundHook } from "@checkstack/backend-api";

/**
 * The team-access inheritance edge's `linksChanged` notification. `index.ts`
 * installs the hook at init; the service calls {@link notifyLinksChanged}
 * after every committed configuration -> system link change. A failing hook never
 * fails the write.
 */
const linksChanged = createLateBoundHook();

/** Install (or clear, with `undefined`) the link-change hook. */
export const setLinksChangedHook = linksChanged.set;

/** Announce a committed link change. */
export const notifyLinksChanged = linksChanged.notify;
