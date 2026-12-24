/**
 * Pure keyboard model of Home's "Needs attention" table: which key means what,
 * when shortcuts are inactive, and the roving-focus reducer.
 *
 *   j / ArrowDown  next row        k / ArrowUp  previous row
 *   Enter          open the row's primary target
 *   x              expand / collapse the row
 *   a              acknowledge        s  snooze
 *   ?              shortcut help
 *
 * Plain keys only: any modifier (Cmd, Ctrl, Alt) belongs to the command
 * palette and the browser, so it is never taken.
 */

export type HomeShortcut =
  | "next"
  | "previous"
  | "open"
  | "expand"
  | "acknowledge"
  | "snooze"
  | "help";

export const HOME_SHORTCUT_HELP: ReadonlyArray<{
  keys: string;
  description: string;
}> = [
  { keys: "j / k", description: "Move to the next or previous row" },
  { keys: "Enter", description: "Open the selected row" },
  { keys: "x", description: "Expand or collapse the selected row" },
  { keys: "a", description: "Say that you are handling the selected row" },
  { keys: "s", description: "Hide the selected row for a while" },
  { keys: "?", description: "Show this help" },
];

/** The page facts a shortcut depends on. */
export interface ShortcutEnvironment {
  /** Focus is in a text input, textarea, select or editable element. */
  typing: boolean;
  /** A dialog (modal) is open. */
  dialogOpen: boolean;
}

/**
 * The shortcut a key press means, or null when it is not one (or shortcuts are
 * inactive: while typing, with a dialog open, or with a modifier held).
 */
export function shortcutForKey({
  key,
  ctrlKey,
  metaKey,
  altKey,
  environment,
}: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  environment: ShortcutEnvironment;
}): HomeShortcut | null {
  if (ctrlKey || metaKey || altKey) return null;
  if (environment.typing || environment.dialogOpen) return null;
  switch (key) {
    case "j":
    case "ArrowDown": {
      return "next";
    }
    case "k":
    case "ArrowUp": {
      return "previous";
    }
    case "Enter": {
      return "open";
    }
    case "x": {
      return "expand";
    }
    case "a": {
      return "acknowledge";
    }
    case "s": {
      return "snooze";
    }
    case "?": {
      return "help";
    }
    default: {
      return null;
    }
  }
}

/** Roving focus: the active row id (null = none yet). */
export interface RowFocusState {
  activeId: string | null;
}

/** The row to land on when a move starts: the first for next, the last for previous. */
export function moveActiveRow({
  ids,
  activeId,
  direction,
}: {
  ids: readonly string[];
  activeId: string | null;
  direction: "next" | "previous";
}): string | null {
  if (ids.length === 0) return null;
  const index = activeId === null ? -1 : ids.indexOf(activeId);
  if (index === -1) return direction === "next" ? ids[0] : ids.at(-1) ?? null;
  const target = direction === "next" ? index + 1 : index - 1;
  // Stop at the ends rather than wrapping: the table is a list, not a ring.
  return ids[Math.min(ids.length - 1, Math.max(0, target))];
}

/** Keep the active row valid when the rows change (filtered, resolved). */
export function reconcileActiveRow({
  ids,
  activeId,
}: {
  ids: readonly string[];
  activeId: string | null;
}): string | null {
  if (activeId === null) return null;
  return ids.includes(activeId) ? activeId : null;
}

/** tabIndex of a row in a roving-tabindex list: the active row, else the first. */
export function rowTabIndex({
  id,
  ids,
  activeId,
}: {
  id: string;
  ids: readonly string[];
  activeId: string | null;
}): 0 | -1 {
  const tabbable = activeId !== null && ids.includes(activeId) ? activeId : ids[0];
  return id === tabbable ? 0 : -1;
}

/** Facts of the event target the shortcut guard needs. */
export function isTypingTarget({
  tagName,
  isContentEditable,
}: {
  tagName: string | undefined;
  isContentEditable: boolean;
}): boolean {
  return (
    isContentEditable ||
    tagName === "INPUT" ||
    tagName === "TEXTAREA" ||
    tagName === "SELECT"
  );
}
