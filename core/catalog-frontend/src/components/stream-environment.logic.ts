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

/** Filter value of streams that have no environment (shown in every environment). */
export const NO_ENVIRONMENT_FILTER_VALUE = "__none__";

/** The Environment column's filter value of a stream. */
export function environmentFilterValue({
  environmentId,
}: {
  environmentId: string | null | undefined;
}): string {
  return environmentId ?? NO_ENVIRONMENT_FILTER_VALUE;
}

/**
 * Filter options of the Environment column: every catalog environment by name
 * (sorted), then "No environment" for streams that apply everywhere. Ids the
 * streams carry but the catalog no longer lists show as "Unknown environment",
 * so a stale assignment stays findable. The default selection is "all" (no
 * option), never the top-bar environment: managers must see every stream.
 */
export function buildEnvironmentFilterOptions({
  environments,
  streamEnvironmentIds,
}: {
  environments: readonly { id: string; name: string }[];
  streamEnvironmentIds: readonly (string | null | undefined)[];
}): { value: string; label: string }[] {
  const known = new Set(environments.map((environment) => environment.id));
  const options = environments
    .map((environment) => ({ value: environment.id, label: environment.name }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
  const unknown = new Set(
    streamEnvironmentIds.filter(
      (id): id is string => typeof id === "string" && !known.has(id),
    ),
  );
  for (const id of unknown) {
    options.push({ value: id, label: "Unknown environment" });
  }
  options.push({ value: NO_ENVIRONMENT_FILTER_VALUE, label: "No environment" });
  return options;
}

/** Display name of a stream's environment for the table cell. */
export function environmentCellLabel({
  environmentId,
  environments,
}: {
  environmentId: string | null | undefined;
  environments: readonly { id: string; name: string }[];
}): string {
  if (!environmentId) return "All environments";
  return (
    environments.find((environment) => environment.id === environmentId)
      ?.name ?? "Unknown environment"
  );
}
