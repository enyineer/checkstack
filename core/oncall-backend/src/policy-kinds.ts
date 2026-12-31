/**
 * The requested problem kinds a policy may not store: not installed, and not on
 * the policy already (a kind whose plugin was removed stays).
 */
export function unknownProblemKinds({
  requested,
  stored,
  installed,
}: {
  requested: string[] | null;
  stored: string[] | null;
  installed: string[];
}): string[] {
  const allowed = new Set([...installed, ...(stored ?? [])]);
  return (requested ?? []).filter((kindId) => !allowed.has(kindId));
}
