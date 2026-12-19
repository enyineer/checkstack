/**
 * The TEAM principal: what a team (not a person) may read, and whether a
 * team's managers vouch for a rule-gated kind. Backs team notification
 * channels, which must never receive an alert about an object the team cannot
 * read.
 *
 * Pure decisions, so the leak matrix is pinned by behavioural tests
 * (`team-principal.test.ts`); the router only loads the facts.
 */

/**
 * Which of `objectIds` a team may read:
 *
 * - an unknown (deleted) team reads nothing;
 * - an id the team holds a read-satisfying role on, directly or inherited
 *   through a system (`teamReadableIds`), is readable;
 * - with `publicReadable` (the anonymous role holds the type's read rule) an id
 *   that is not team-private is readable, exactly as a guest could read it.
 *
 * Teams hold no global rules, so nothing else grants access. Order is kept.
 */
export function decideTeamReadable({
  objectIds,
  teamExists,
  teamReadableIds,
  publicReadable,
  privateIds,
}: {
  objectIds: readonly string[];
  teamExists: boolean;
  teamReadableIds: ReadonlySet<string>;
  publicReadable: boolean;
  privateIds: ReadonlySet<string>;
}): string[] {
  if (!teamExists) return [];
  return objectIds.filter(
    (id) => teamReadableIds.has(id) || (publicReadable && !privateIds.has(id)),
  );
}

/**
 * The teams at least one CURRENT manager of which holds the rule (the
 * "manager vouches" rule for rule-gated kinds). A team without managers is
 * never vouched for.
 */
export function teamsVouchedByManagers({
  teamIds,
  managers,
  ruleHolders,
}: {
  teamIds: readonly string[];
  managers: ReadonlyArray<{ teamId: string; userId: string }>;
  ruleHolders: ReadonlySet<string>;
}): string[] {
  const vouched = new Set(
    managers.filter((m) => ruleHolders.has(m.userId)).map((m) => m.teamId),
  );
  return teamIds.filter((teamId) => vouched.has(teamId));
}
