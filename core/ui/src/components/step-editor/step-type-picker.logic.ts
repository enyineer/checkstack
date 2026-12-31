/**
 * Pure rules of the step type picker: text matching, grouping and the
 * listbox highlight. Free of React so they are unit-tested directly.
 */

/** The fields of an option the logic needs; hosts may carry more. */
export interface StepTypeOptionBase {
  id: string;
  label: string;
  description?: string;
  /** Group heading in the list. */
  category: string;
  /** Extra words the search matches (qualified id, owner, aliases). */
  keywords?: readonly string[];
}

/** Whether an option matches the typed text (label, description, category, keywords). */
export function matchesStepTypeQuery({
  option,
  query,
}: {
  option: StepTypeOptionBase;
  query: string;
}): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    option.label,
    option.description ?? "",
    option.category,
    ...(option.keywords ?? []),
  ].some((text) => text.toLowerCase().includes(q));
}

/** Group a list under its categories, keeping the order of first appearance. */
export function groupStepTypeOptions<T extends StepTypeOptionBase>(
  options: readonly T[],
): Array<{ category: string; options: T[] }> {
  const groups: Array<{ category: string; options: T[] }> = [];
  for (const option of options) {
    const existing = groups.find((group) => group.category === option.category);
    if (existing) existing.options.push(option);
    else groups.push({ category: option.category, options: [option] });
  }
  return groups;
}

/** Flatten groups back to the order the list shows (the arrow-key order). */
export function displayOrderOf<T extends StepTypeOptionBase>(
  options: readonly T[],
): T[] {
  return groupStepTypeOptions(options).flatMap((group) => group.options);
}

/**
 * Move the highlight by `delta` through `ids` (wrapping). An unknown or empty
 * current id starts from the first (down) or last (up) entry.
 */
export function moveHighlight({
  ids,
  current,
  delta,
}: {
  ids: readonly string[];
  current: string | undefined;
  delta: number;
}): string | undefined {
  if (ids.length === 0) return undefined;
  const index = current === undefined ? -1 : ids.indexOf(current);
  if (index === -1) return delta >= 0 ? ids[0] : ids.at(-1);
  const next = (((index + delta) % ids.length) + ids.length) % ids.length;
  return ids[next];
}

/** Keep the highlight on a visible option; fall back to the first. */
export function settleHighlight({
  ids,
  current,
}: {
  ids: readonly string[];
  current: string | undefined;
}): string | undefined {
  if (current !== undefined && ids.includes(current)) return current;
  return ids[0];
}
