/**
 * Trigger label of the environment picker: the selected environment's name,
 * "All environments" when none is selected, and a neutral label when the URL
 * names an environment that does not exist (deleted, or no access). While the
 * list could not be loaded nobody knows whether it exists, so that says less.
 */
export function environmentPickerLabel({
  environments,
  environmentId,
  loaded = true,
}: {
  environments: readonly { id: string; name: string }[];
  environmentId: string | undefined;
  /** False while the list of environments could not be loaded. */
  loaded?: boolean;
}): string {
  if (environmentId === undefined) return "All environments";
  if (!loaded) return "One environment";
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
