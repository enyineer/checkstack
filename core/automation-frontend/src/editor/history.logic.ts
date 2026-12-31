/**
 * Pure undo / redo history for the automation editor draft.
 *
 * The history stores SNAPSHOTS of the draft taken just BEFORE each change
 * (`past`) and the snapshots undone since the last change (`future`). The
 * caller owns the live value; `undo` / `redo` hand back the snapshot to
 * restore and the snapshot to remember in its place.
 *
 * Typing is coalesced: consecutive changes that carry the same coalescing key
 * (one per focused text field) and arrive less than `windowMs` apart extend the
 * current step instead of pushing a new one, so one burst of typing undoes in
 * one go. A change without a key (a click, an add, a reorder) is always its
 * own step.
 *
 * Kept free of React and DOM so it is unit-tested directly.
 */

/** Most steps the editor keeps; older ones fall off the front. */
export const HISTORY_LIMIT = 75;

/** Pause that ends a typing burst (ms). */
export const COALESCE_WINDOW_MS = 500;

export interface HistoryState<T> {
  /** Snapshots before each change, oldest first. */
  past: readonly T[];
  /** Snapshots undone since the last change, next redo first. */
  future: readonly T[];
  /** The typing burst the last change belonged to, if any. */
  burst?: { key: string; at: number };
}

export function emptyHistory<T>(): HistoryState<T> {
  return { past: [], future: [] };
}

/**
 * Record a change. `before` is the draft as it was just before the change.
 * Clears the redo stack (a new edit forks history).
 */
export function recordChange<T>({
  state,
  before,
  coalesceKey,
  now,
  limit = HISTORY_LIMIT,
  windowMs = COALESCE_WINDOW_MS,
}: {
  state: HistoryState<T>;
  before: T;
  coalesceKey?: string;
  now: number;
  limit?: number;
  windowMs?: number;
}): HistoryState<T> {
  const coalesce =
    coalesceKey !== undefined &&
    state.burst !== undefined &&
    state.burst.key === coalesceKey &&
    now - state.burst.at < windowMs &&
    state.past.length > 0;
  const past = coalesce
    ? state.past
    : [...state.past, before].slice(-Math.max(1, limit));
  return {
    past,
    future: [],
    burst: coalesceKey === undefined ? undefined : { key: coalesceKey, at: now },
  };
}

export interface HistoryMove<T> {
  state: HistoryState<T>;
  /** The snapshot the caller should restore. */
  restore: T;
}

/** Step back. `current` is the live draft, kept for redo. */
export function undo<T>({
  state,
  current,
  limit = HISTORY_LIMIT,
}: {
  state: HistoryState<T>;
  current: T;
  limit?: number;
}): HistoryMove<T> | undefined {
  const restore = state.past.at(-1);
  if (state.past.length === 0) return undefined;
  return {
    restore: restore as T,
    state: {
      past: state.past.slice(0, -1),
      future: [current, ...state.future].slice(0, Math.max(1, limit)),
    },
  };
}

/** Step forward again. `current` is the live draft, kept for undo. */
export function redo<T>({
  state,
  current,
  limit = HISTORY_LIMIT,
}: {
  state: HistoryState<T>;
  current: T;
  limit?: number;
}): HistoryMove<T> | undefined {
  if (state.future.length === 0) return undefined;
  const [restore, ...future] = state.future;
  return {
    restore: restore as T,
    state: {
      past: [...state.past, current].slice(-Math.max(1, limit)),
      future,
    },
  };
}

export type HistoryShortcut = "undo" | "redo";

/** The keyboard event fields the shortcut check reads. */
export interface ShortcutEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented?: boolean;
  target: EventTarget | null;
}

const TEXT_INPUT_TYPES = new Set([
  "",
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
]);

interface ElementLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

/**
 * True when the element keeps its own undo stack: a text input, a textarea, a
 * contenteditable region, or anything inside a Monaco code editor (whose hidden
 * textarea owns its undo).
 */
export function isOwnUndoElement(target: EventTarget | null): boolean {
  const element = target as ElementLike | null;
  if (!element || typeof element.closest !== "function") return false;
  if (element.closest(".monaco-editor")) return true;
  if (element.isContentEditable) return true;
  const tag = element.tagName?.toLowerCase();
  if (tag === "textarea") return true;
  if (tag === "input") {
    return TEXT_INPUT_TYPES.has((element.type ?? "").toLowerCase());
  }
  return false;
}

/**
 * Map a keydown to an editor history command.
 *
 * - Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z and Ctrl+Y redo.
 * - Focus in a text field, textarea, contenteditable or code editor: the
 *   field's own undo wins, so the editor does nothing.
 * - Focus inside a dialog (the Add dialog, a confirm): the dialog's
 *   keyboard handling wins, the draft behind it is not touched.
 */
export function historyShortcutFor(
  event: ShortcutEventLike,
): HistoryShortcut | undefined {
  if (event.defaultPrevented || event.altKey) return undefined;
  if (!event.ctrlKey && !event.metaKey) return undefined;
  const key = event.key.toLowerCase();
  let command: HistoryShortcut | undefined;
  if (key === "z") command = event.shiftKey ? "redo" : "undo";
  else if (key === "y" && event.ctrlKey && !event.shiftKey) command = "redo";
  if (!command) return undefined;
  if (isOwnUndoElement(event.target)) return undefined;
  const element = event.target as ElementLike | null;
  if (
    element &&
    typeof element.closest === "function" &&
    element.closest('[role="dialog"], [role="alertdialog"]')
  ) {
    return undefined;
  }
  return command;
}
