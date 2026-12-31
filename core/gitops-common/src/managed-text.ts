/**
 * What a reader sees on something that a file in Git owns. Every badge, tooltip
 * and disabled button uses these, so the lock has one name. A guard
 * (`scripts/git-managed-text.test.ts`) fails on any other wording.
 */

/** The name of the lock, on a badge or as a heading. */
export const GIT_MANAGED_LABEL = "Managed in Git";

/** Why it cannot be changed here, and where it can. */
export const GIT_MANAGED_REASON = `${GIT_MANAGED_LABEL}. Change it in the repository.`;
