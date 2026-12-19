/**
 * Trigger label of the environment picker: the selected environment's name,
 * "All environments" when none is selected, and a neutral label when the URL
 * names an environment that does not exist (deleted, or no access).
 */
export function environmentPickerLabel({
  environments,
  environmentId,
}: {
  environments: readonly { id: string; name: string }[];
  environmentId: string | undefined;
}): string {
  if (environmentId === undefined) return "All environments";
  return (
    environments.find((env) => env.id === environmentId)?.name ??
    "Unknown environment"
  );
}

/**
 * The organization's default environment id: the environment flagged
 * `isDefault`, or `undefined` when none is set.
 */
export function organizationDefaultEnvironmentId({
  environments,
}: {
  environments: readonly { id: string; isDefault?: boolean }[];
}): string | undefined {
  return environments.find((env) => env.isDefault)?.id;
}
