import React from "react";
import {
  emptyHistory,
  historyShortcutFor,
  isOwnUndoElement,
  recordChange,
  redo as redoMove,
  undo as undoMove,
  type HistoryState,
} from "./history.logic";

/**
 * One stable id per focused text element, for typing-burst coalescing.
 *
 * @perCopy undo state of the one automation editor on the page.
 */
const elementKeys = new WeakMap<object, string>();
/** @perCopy undo state of the one automation editor on the page. */
let elementKeyCounter = 0;

/**
 * Coalescing key for an element: a text field (or the Monaco editor around
 * its textarea) gets a stable key, so a burst of typing in it is one undo
 * step. Anything else (a button, a select) has no key, so its change is a step
 * of its own.
 */
export function coalesceKeyFor(element: Element | null): string | undefined {
  if (!element || !isOwnUndoElement(element)) return undefined;
  const owner = element.closest(".monaco-editor") ?? element;
  let key = elementKeys.get(owner);
  if (!key) {
    elementKeyCounter += 1;
    key = `field-${elementKeyCounter}`;
    elementKeys.set(owner, key);
  }
  return key;
}

/**
 * The text field the user is typing in right now, or null after any other
 * interaction. Tracked from the events themselves rather than from focus:
 * Safari does not focus a clicked button, so "focus is still in the name
 * field" would wrongly merge a click on Add into the typing burst.
 *
 * @perCopy undo state of the one automation editor on the page.
 */
let typingTarget: Element | null = null;

function trackInteraction(event: Event): void {
  const target = event.target instanceof Element ? event.target : null;
  const typing =
    target !== null &&
    isOwnUndoElement(target) &&
    (event.type !== "keydown" ||
      (event as KeyboardEvent).key.length === 1 ||
      (event as KeyboardEvent).key === "Backspace" ||
      (event as KeyboardEvent).key === "Delete");
  if (typing) typingTarget = target;
  else if (event.type !== "keydown" || !isModifierOnly(event as KeyboardEvent)) {
    typingTarget = null;
  }
}

const isModifierOnly = (event: KeyboardEvent): boolean =>
  ["Shift", "Control", "Alt", "Meta"].includes(event.key);

const TRACKED_EVENTS = ["input", "change", "keydown", "pointerdown"] as const;

/** Coalescing key for the change being recorded right now. */
export function currentCoalesceKey(): string | undefined {
  return coalesceKeyFor(typingTarget);
}

export interface DraftHistory {
  /** Call right BEFORE applying a change to the draft. */
  record: (options?: { coalesceKey?: string | null }) => void;
  undo: () => void;
  redo: () => void;
  /** Forget all steps (after load and save). */
  reset: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * Undo / redo for an editor draft held by the caller. The caller passes the
 * live `snapshot` and a `restore` that puts a snapshot back, and calls
 * `record()` before every change. Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y are
 * handled on the window while `shortcutsEnabled`, except where a text field or
 * code editor keeps its own undo (see `historyShortcutFor`).
 */
export function useDraftHistory<T>({
  snapshot,
  restore,
  shortcutsEnabled,
}: {
  snapshot: T;
  restore: (snapshot: T) => void;
  shortcutsEnabled: boolean;
}): DraftHistory {
  const historyRef = React.useRef<HistoryState<T>>(emptyHistory<T>());
  const [, setVersion] = React.useState(0);
  const bump = React.useCallback(() => setVersion((v) => v + 1), []);

  // Latest values for the stable callbacks below.
  const snapshotRef = React.useRef(snapshot);
  snapshotRef.current = snapshot;
  const restoreRef = React.useRef(restore);
  restoreRef.current = restore;

  const record = React.useCallback(
    (options?: { coalesceKey?: string | null }) => {
      const coalesceKey =
        options?.coalesceKey === null
          ? undefined
          : (options?.coalesceKey ?? currentCoalesceKey());
      const before = historyRef.current;
      historyRef.current = recordChange({
        state: before,
        before: snapshotRef.current,
        coalesceKey,
        now: Date.now(),
      });
      // Re-render only when the buttons' enabled state can change.
      if (
        before.past.length !== historyRef.current.past.length ||
        before.future.length > 0
      ) {
        bump();
      }
    },
    [bump],
  );

  const undo = React.useCallback(() => {
    const move = undoMove({ state: historyRef.current, current: snapshotRef.current });
    if (!move) return;
    historyRef.current = move.state;
    restoreRef.current(move.restore);
    bump();
  }, [bump]);

  const redo = React.useCallback(() => {
    const move = redoMove({ state: historyRef.current, current: snapshotRef.current });
    if (!move) return;
    historyRef.current = move.state;
    restoreRef.current(move.restore);
    bump();
  }, [bump]);

  const reset = React.useCallback(() => {
    historyRef.current = emptyHistory<T>();
    bump();
  }, [bump]);

  // Follow which field is being typed in (capture phase, before React).
  React.useEffect(() => {
    for (const type of TRACKED_EVENTS) {
      globalThis.addEventListener(type, trackInteraction, true);
    }
    return () => {
      for (const type of TRACKED_EVENTS) {
        globalThis.removeEventListener(type, trackInteraction, true);
      }
      typingTarget = null;
    };
  }, []);

  React.useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const command = historyShortcutFor(event);
      if (!command) return;
      event.preventDefault();
      if (command === "undo") undo();
      else redo();
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [shortcutsEnabled, undo, redo]);

  return {
    record,
    undo,
    redo,
    reset,
    canUndo: historyRef.current.past.length > 0,
    canRedo: historyRef.current.future.length > 0,
  };
}
