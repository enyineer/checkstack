import { createLateBoundHook } from "@checkstack/backend-api";

/**
 * "An objective was deleted": `index.ts` installs the hook at init and the
 * service calls {@link notifyObjectiveDeleted} after a committed delete. The
 * hook removes the objective's "SLO breached" problems. A failing hook never
 * fails the delete (problems of a deleted objective are only history;
 * retention removes them eventually). Objectives removed with their system
 * need nothing: the problems platform deletes a deleted system's problems.
 */
const objectiveDeleted = createLateBoundHook<{ objectiveId: string }>();

/** Install (or clear, with `undefined`) the objective-deleted hook. */
export const setObjectiveDeletedHook = objectiveDeleted.set;

/** Announce a committed objective delete. */
export const notifyObjectiveDeleted = objectiveDeleted.notify;
