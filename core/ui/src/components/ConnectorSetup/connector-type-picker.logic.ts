/**
 * Pure rules of `ConnectorTypePicker`: arrow-key navigation of a radio group
 * and which radio is the tab stop. See `connector-type-picker.logic.test.ts`.
 */

/**
 * The index a key moves to, or `undefined` when the key does not navigate.
 * Arrow keys step (and wrap), Home / End jump; disabled options are skipped.
 */
export function nextRadioIndex({
  key,
  current,
  disabled,
}: {
  key: string;
  /** The focused option's index. */
  current: number;
  /** Per option: cannot be picked. */
  disabled: readonly boolean[];
}): number | undefined {
  const count = disabled.length;
  if (count === 0) return undefined;
  const step =
    key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (step !== 0) {
    for (let offset = 1; offset <= count; offset += 1) {
      const index = (((current + step * offset) % count) + count) % count;
      if (!disabled[index]) return index;
    }
    return undefined;
  }
  if (key === "Home") {
    const index = disabled.findIndex((entry) => !entry);
    return index === -1 ? undefined : index;
  }
  if (key === "End") {
    const index = disabled.lastIndexOf(false);
    return index === -1 ? undefined : index;
  }
  return undefined;
}

/**
 * The option that is the group's one tab stop: the selected one, else the
 * first that can be picked (so Tab always enters the group).
 */
export function tabStopIndex({
  selected,
  disabled,
}: {
  selected: number;
  disabled: readonly boolean[];
}): number {
  if (selected >= 0 && !disabled[selected]) return selected;
  return Math.max(0, disabled.findIndex((entry) => !entry));
}
