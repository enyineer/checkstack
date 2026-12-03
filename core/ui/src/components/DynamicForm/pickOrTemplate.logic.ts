/**
 * Which control a pick-or-template field shows.
 *
 * - The operator's explicit choice (toggle) wins.
 * - A load error (no resolver, no permission) forces the template input - a
 *   picker with nothing to pick would block the field.
 * - A template value (`{{ ... }}`) shows as a template.
 * - A value that is not one of the loaded options (a deleted entity, a
 *   hand-typed id) shows as-is in the template input instead of rendering as
 *   an empty picker that hides the stored value.
 * - Otherwise: the picker.
 */
export function pickOrTemplateMode({
  value,
  options,
  loadError,
  userChoice,
}: {
  value: string;
  /** Undefined while still loading. */
  options: ReadonlyArray<{ value: string }> | undefined;
  loadError: string | undefined;
  /** true = operator chose template, false = chose the picker. */
  userChoice: boolean | undefined;
}): "pick" | "template" {
  if (loadError) return "template";
  if (userChoice !== undefined) return userChoice ? "template" : "pick";
  if (value.includes("{{")) return "template";
  if (value !== "" && options !== undefined && !options.some((o) => o.value === value)) {
    return "template";
  }
  return "pick";
}
