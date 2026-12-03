/**
 * Which way the manage page exposes an environment's key/value fields.
 *
 * - `edit`: the caller holds MANAGE on this environment (global rule or a team
 *   grant) and it is not GitOps-locked, so the full editor opens.
 * - `view`: the server returned the fields but the caller cannot edit them
 *   here: a team user who manages a system (and so may attach ANY environment)
 *   looking at another team's environment, or any manager of a GitOps-locked
 *   one.
 * - `none`: the server withheld the fields (`fieldsHidden`), because the caller
 *   could not attach a system to this environment. The read rule itself lives
 *   server-side in `decideEnvironmentFieldsScope` (catalog-common); this helper
 *   only maps its result onto row actions.
 *
 * Kept pure so the decision is pinned by a behavioral test.
 */
export type EnvironmentFieldsAccess = "edit" | "view" | "none";

export function resolveEnvironmentFieldsAccess({
  canManage,
  isLocked,
  fieldsHidden,
}: {
  /** MANAGE verdict for THIS environment (global rule or team grant). */
  canManage: boolean;
  /** The environment is GitOps-managed (edits go through its source repo). */
  isLocked: boolean;
  /** The server withheld this environment's fields from the caller. */
  fieldsHidden: boolean;
}): EnvironmentFieldsAccess {
  if (canManage && !isLocked) return "edit";
  return fieldsHidden ? "none" : "view";
}

/** One key/value row of the read-only fields view, sorted by key. */
export interface EnvironmentFieldEntry {
  key: string;
  value: string;
}

/**
 * Flatten an environment's `metadata` into display rows. Non-string values
 * (GitOps may store numbers/booleans/objects) are JSON-encoded so nothing is
 * silently dropped; rows are sorted by key for a stable read-only view.
 */
export function toFieldEntries(
  metadata: Record<string, unknown> | null | undefined,
): EnvironmentFieldEntry[] {
  return Object.entries(metadata ?? {})
    .map(([key, value]) => ({
      key,
      value: typeof value === "string" ? value : JSON.stringify(value) ?? "",
    }))
    .toSorted((a, b) => a.key.localeCompare(b.key));
}
