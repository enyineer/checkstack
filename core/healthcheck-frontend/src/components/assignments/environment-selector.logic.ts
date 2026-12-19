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
