/**
 * Pure, DOM-free logic for the per-assignment environment selector. Kept
 * separate from the React component so it can be unit-tested in the repo-root
 * `bun test` run (which has no happy-dom).
 *
 * The selector has three modes that map to the `environmentIds` wire value
 * (semantics locked in the environments plan, §2/§7.1):
 * - "all"      => `null`  : run for ALL environments the system belongs to.
 * - "specific" => `string[]` (non-empty): run for exactly those env ids.
 * - "none"     => `[]`    : opt out, run ONCE with no environment.
 */
export type EnvironmentSelectorMode = "all" | "specific" | "none";

/**
 * Derive the UI mode from the stored `environmentIds` wire value.
 * `null`/`undefined` = all; `[]` = none; non-empty = specific.
 */
export function modeFromEnvironmentIds(
  environmentIds: string[] | null | undefined,
): EnvironmentSelectorMode {
  if (environmentIds === null || environmentIds === undefined) return "all";
  if (environmentIds.length === 0) return "none";
  return "specific";
}

export interface SelectableEnvironment {
  id: string;
  name: string;
  systemIds: ReadonlyArray<string>;
}

/**
 * Where a check runs on one system, for the systems table. A selection that
 * matches none of the system's environments does not run at all, so it says so.
 * An environment missing from `environments` was deleted or is hidden from the
 * reader; the table cannot tell which, so it only calls it unknown.
 */
export function describeEnvironmentSelection({
  environmentIds,
  systemId,
  environments,
}: {
  environmentIds: string[] | null;
  systemId: string;
  environments: ReadonlyArray<SelectableEnvironment>;
}): string {
  if (environmentIds === null) {
    const count = environments.filter(({ systemIds }) => systemIds.includes(systemId)).length;
    return count === 0 ? "No environments" : `All (${count})`;
  }
  if (environmentIds.length === 0) return "None";
  const selected = environmentIds.map((id) =>
    environments.find((environment) => environment.id === id),
  );
  const names = selected.map((environment) => environment?.name ?? "Unknown environment").join(", ");
  const runsNowhere = selected.every(
    (environment) => environment !== undefined && !environment.systemIds.includes(systemId),
  );
  return runsNowhere ? `Does not run: the system is not in ${names}` : names;
}
