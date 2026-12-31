/**
 * When a validation problem is allowed to turn red.
 *
 * A brand-new automation is incomplete by definition (no name, no service
 * account, no trigger), so showing every missing field as an error before the
 * user did anything reads as "you already failed". The rule, applied to every
 * editor field, card and sheet:
 *
 *   - a field's error is visible once the field was TOUCHED (edited, then left)
 *   - or once the user attempted to save (`submitted`), which reveals them all
 *
 * A saved automation is not new: its cards show their problems right away.
 * Pure and DOM-free so the rule is unit-tested in isolation.
 */

export interface VisibilityState {
  /** Keys of fields / cards the user has interacted with and left. */
  touched: ReadonlySet<string>;
  /** True once the user tried to save. */
  submitted: boolean;
}

/** Stable keys for the fields owned by the page itself. */
export const FIELD_KEYS = {
  name: "field:name",
  runAs: "field:runAs",
} as const;

export function triggerKey({ id, index }: { id?: string; index: number }): string {
  return `trigger:${id || index}`;
}

export function conditionKey({ index }: { index: number }): string {
  return `condition:${index}`;
}

export function actionKey({ id }: { id: string }): string {
  return `action:${id}`;
}

/** Should the error for `key` be shown right now? */
export function isErrorVisible({
  state,
  key,
}: {
  state: VisibilityState;
  key: string;
}): boolean {
  return state.submitted || state.touched.has(key);
}
