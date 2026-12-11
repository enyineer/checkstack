/**
 * DOM-free logic of `NumberInput`: turn what the person typed into the value
 * the field commits. Kept apart from the component so it is unit-testable.
 */

export interface CommitNumberArgs {
  /** The text in the input. */
  draft: string;
  /** The value before the edit (restored when the text is not a number). */
  current: number | undefined;
  /** An empty input commits `undefined` (else the previous value is kept). */
  optional?: boolean;
  min?: number;
  max?: number;
  /** Round to a whole number. */
  integer?: boolean;
}

export type CommitNumberResult =
  /** Commit this value (`undefined` clears an optional field). */
  | { kind: "commit"; value: number | undefined }
  /** Nothing usable was typed: show `current` again. */
  | { kind: "revert" };

/**
 * The value an edit commits: blank clears an optional field, a number is
 * rounded (integer fields) and clamped to `min` / `max`, anything else
 * reverts to the previous value.
 */
export function commitNumber({
  draft,
  current,
  optional = false,
  min,
  max,
  integer = false,
}: CommitNumberArgs): CommitNumberResult {
  const trimmed = draft.trim();
  if (trimmed === "") {
    return optional ? { kind: "commit", value: undefined } : { kind: "revert" };
  }
  const parsed = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(parsed)) return { kind: "revert" };
  let next = integer ? Math.round(parsed) : parsed;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  if (next === current) return { kind: "commit", value: current };
  return { kind: "commit", value: next };
}

/** The text an input shows for a value. */
export function numberToDraft(value: number | undefined): string {
  return value === undefined ? "" : String(value);
}
