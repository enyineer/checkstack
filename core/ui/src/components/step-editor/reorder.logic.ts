/**
 * Pure rules for reordering the steps of a list, and the sentences a screen
 * reader hears for it. Kept free of React so they are unit-tested directly.
 */

/** Move the item at `from` to `to` (both clamped into the list). */
export function moveItem<T>({
  items,
  from,
  to,
}: {
  items: readonly T[];
  from: number;
  to: number;
}): T[] {
  const next = [...items];
  if (from < 0 || from >= next.length) return next;
  const target = Math.max(0, Math.min(next.length - 1, to));
  if (target === from) return next;
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved as T);
  return next;
}

/** Whether a step can move one place up / down. */
export function moveAvailability({
  index,
  count,
}: {
  index: number;
  count: number;
}): { canMoveUp: boolean; canMoveDown: boolean } {
  return { canMoveUp: index > 0, canMoveDown: index < count - 1 };
}

/**
 * "Step 3 moved to position 2 of 5." Positions are 1-based. A `label` names
 * the step when it has a title ("Step 3 (Log in) moved ...").
 */
export function moveAnnouncement({
  noun = "Step",
  label,
  from,
  to,
  count,
}: {
  noun?: string;
  label?: string;
  from: number;
  to: number;
  count: number;
}): string {
  const who = label ? `${noun} ${from + 1} (${label})` : `${noun} ${from + 1}`;
  return `${who} moved to position ${to + 1} of ${count}.`;
}

/** What a screen reader hears when a drag starts or moves over a position. */
export function dragAnnouncement({
  kind,
  noun = "Step",
  label,
  index,
  overIndex,
  count,
}: {
  kind: "start" | "over" | "drop" | "cancel";
  noun?: string;
  label?: string;
  index: number;
  overIndex?: number;
  count: number;
}): string {
  const who = label ? `${noun} ${index + 1} (${label})` : `${noun} ${index + 1}`;
  switch (kind) {
    case "start": {
      return `Picked up ${who} of ${count}. Use the arrow keys to move it, Space to drop it, Escape to cancel.`;
    }
    case "over": {
      return `${who} is over position ${(overIndex ?? index) + 1} of ${count}.`;
    }
    case "drop": {
      return overIndex === undefined || overIndex === index
        ? `${who} dropped at position ${index + 1} of ${count}.`
        : moveAnnouncement({ noun, label, from: index, to: overIndex, count });
    }
    case "cancel": {
      return `Move cancelled. ${who} is back at position ${index + 1} of ${count}.`;
    }
  }
}
