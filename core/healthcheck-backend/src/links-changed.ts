import {
  createLateBoundHook,
  type ResourceRegistration,
} from "@checkstack/backend-api";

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

type BeforeLinksChange = ResourceRegistration["beforeLinksChange"];

let beforeLinksChange: BeforeLinksChange | undefined;

/** Install (or clear, with `undefined`) the check that runs before an unassign. */
export function setBeforeLinksChangeHook(
  next: BeforeLinksChange | undefined,
): void {
  beforeLinksChange = next;
}

/**
 * Tell the inheritance edge which systems a check keeps, BEFORE one is
 * unassigned. Unlike {@link notifyLinksChanged} a failure is thrown: the check
 * may be private only through its systems, so it must then stay assigned.
 */
export const announceLinksChange: BeforeLinksChange = async (args) => {
  await beforeLinksChange?.(args);
};
