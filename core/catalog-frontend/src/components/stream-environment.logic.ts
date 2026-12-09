/** Select value of "every environment" (a Select item needs a non-empty value). */
export const NO_STREAM_ENVIRONMENT = "__none__";

/** The Select value for a stream's environment (`null` = every environment). */
export function toEnvironmentSelectValue({
  environmentId,
}: {
  environmentId: string | null | undefined;
}): string {
  return environmentId ?? NO_STREAM_ENVIRONMENT;
}

/** The stream's environment id for a Select value (`null` = every environment). */
export function fromEnvironmentSelectValue({
  value,
}: {
  value: string;
}): string | null {
  return value === NO_STREAM_ENVIRONMENT ? null : value;
}

/**
 * Environment choices of the picker: the catalog's environments by name, plus
 * the stream's current one when the catalog no longer lists it (so an old
 * assignment stays visible and can be cleared instead of silently vanishing).
 */
export function buildEnvironmentChoices({
  environments,
  currentId,
}: {
  environments: readonly { id: string; name: string }[];
  currentId: string | null | undefined;
}): { id: string; name: string }[] {
  const choices = environments
    .map((environment) => ({ id: environment.id, name: environment.name }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  if (currentId && !choices.some((choice) => choice.id === currentId)) {
    choices.push({ id: currentId, name: "Unknown environment" });
  }
  return choices;
}
