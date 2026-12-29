/**
 * Clean up after teams that were deleted by a release that left them in
 * escalation policies: a step that alerts such a team alerts nobody. Deleting a
 * team cleans up at once now, so later starts find nothing to do.
 *
 * A failed lookup is thrown and never taken for a deleted team, so
 * `runUpgradeStep` repeats it.
 */
export async function removeMissingTeams({
  teamIds,
  teamExists,
  removeTeam,
}: {
  teamIds: readonly string[];
  teamExists(args: { teamId: string }): Promise<boolean>;
  removeTeam(args: { teamId: string }): Promise<void>;
}): Promise<void> {
  for (const teamId of teamIds) {
    if (!(await teamExists({ teamId }))) await removeTeam({ teamId });
  }
}
