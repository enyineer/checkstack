/**
 * Pure logic for {@link SystemEntityPicker}, extracted so the manual-entry
 * fallback decision can be unit-tested without rendering the catalog-backed
 * picker (which pulls in `@checkstack/ui` / Monaco).
 */

/** One row of the entity picker. */
export interface EntityPickerItem {
  id: string;
  label: string;
  description: string;
}

/**
 * Maps contributed resolver options to picker rows, keeping the resolver's
 * order. The description falls back to the raw id so an operator can tell
 * same-named entities apart.
 */
export function toEntityPickerItems({
  options,
}: {
  options: ReadonlyArray<{ value: string; label: string; description?: string }>;
}): EntityPickerItem[] {
  return options.map((option) => ({
    id: option.value,
    label: option.label,
    description: option.description ?? option.value,
  }));
}

/**
 * Decides whether the picker should open in manual-entry mode for a given
 * `entity` value and the set of known catalog system ids. Templates and ids
 * that aren't in the catalog drop to manual entry so they still round-trip;
 * a blank value or a known system id uses the live picker.
 */
export function shouldStartManual({
  value,
  knownSystemIds,
}: {
  value: string;
  knownSystemIds: ReadonlySet<string>;
}): boolean {
  if (value.length === 0) return false;
  if (value.includes("{{")) return true;
  return !knownSystemIds.has(value);
}

/**
 * Whether the picker shows its text field now. `choice` is what the operator
 * picked (or typed); without one it follows the value. While the systems are
 * still loading (`knownSystemIds` undefined) only a template is known to need
 * the text field: every id would otherwise count as unknown.
 */
export function isManualEntry({
  choice,
  value,
  knownSystemIds,
}: {
  choice: boolean | undefined;
  value: string;
  knownSystemIds: ReadonlySet<string> | undefined;
}): boolean {
  if (choice !== undefined) return choice;
  if (!knownSystemIds) return value.includes("{{");
  return shouldStartManual({ value, knownSystemIds });
}
