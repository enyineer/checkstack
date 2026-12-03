/**
 * Authorization for `resolveResourceNames` (handler-enforced; see the
 * contract's `accessNote`).
 *
 * The endpoint turns opaque resource ids into display names via the owning
 * plugin's resolver. Without a check it would let any logged-in user learn the
 * name of ANY resource id (including private ones). The Teams page only needs
 * names for the grants of a team the viewer can see, so:
 *
 * - a global `auth.teams.read` holder (or a service) may resolve every id;
 * - anyone else only gets ids that are granted to a team they are a member or
 *   manager of. Other ids are silently omitted (the UI falls back to the id).
 */
export function resolvableResourceIds({
  requestedIds,
  grantsByObject,
  callerTeamIds,
  hasGlobalTeamsRead,
}: {
  requestedIds: readonly string[];
  /** Team grants per object id (from the relation-tuple store). */
  grantsByObject: ReadonlyArray<{
    objectId: string;
    teams: ReadonlyArray<{ teamId: string }>;
  }>;
  /** Teams the caller is a member or manager of. */
  callerTeamIds: ReadonlySet<string>;
  hasGlobalTeamsRead: boolean;
}): string[] {
  const unique = [...new Set(requestedIds)];
  if (hasGlobalTeamsRead) return unique;
  if (callerTeamIds.size === 0) return [];
  const visible = new Set(
    grantsByObject
      .filter((o) => o.teams.some((t) => callerTeamIds.has(t.teamId)))
      .map((o) => o.objectId),
  );
  return unique.filter((id) => visible.has(id));
}
