/**
 * Wiring for "an objective was deleted" (same pattern as `links-changed.ts`):
 * the SLO service is constructed in several places (router, GitOps), so
 * `index.ts` installs ONE hook here at init and the service calls
 * {@link notifyObjectiveDeleted} after a committed delete. The hook removes
 * the objective's "SLO breached" problems; it holds no state, so every pod
 * behaves identically. (Objectives removed with their system need nothing:
 * the problems platform deletes a deleted system's problems itself.)
 */
let hook: ((args: { objectiveId: string }) => Promise<void>) | undefined;

/** Install (or clear, with `undefined`) the objective-deleted hook. */
export function setObjectiveDeletedHook(
  next: ((args: { objectiveId: string }) => Promise<void>) | undefined,
): void {
  hook = next;
}

/** Announce a committed objective delete. A failing hook never fails the delete. */
export async function notifyObjectiveDeleted(args: { objectiveId: string }): Promise<void> {
  try {
    await hook?.(args);
  } catch {
    // Problems of a deleted objective are only history; retention removes
    // them eventually even if this cleanup failed.
  }
}
