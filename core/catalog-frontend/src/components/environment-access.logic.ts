/**
 * Which way the manage page exposes an environment's key/value fields.
 *
 * - `edit`: the caller holds MANAGE on this environment (global rule or a team
 *   grant) and it is not GitOps-locked, so the full editor opens.
 * - `view`: everyone else who can see the row. Environment reads are public
 *   (`listEnvironments` / `getEnvironment` are not team-filtered), and
 *   attaching a system is authorized by MANAGE on the SYSTEM alone - so a
 *   team-scoped user may attach ANY environment and must be able to read its
 *   fields before doing so. A GitOps-locked environment cannot be edited here
 *   either, so its managers also get the read-only view.
 *
 * Kept pure so the decision is pinned by a behavioral test.
 */
export type EnvironmentFieldsAccess = "edit" | "view";

export function resolveEnvironmentFieldsAccess({
  canManage,
  isLocked,
}: {
  /** MANAGE verdict for THIS environment (global rule or team grant). */
  canManage: boolean;
  /** The environment is GitOps-managed (edits go through its source repo). */
  isLocked: boolean;
}): EnvironmentFieldsAccess {
  return canManage && !isLocked ? "edit" : "view";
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
