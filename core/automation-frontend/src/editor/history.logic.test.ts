import { describe, expect, it } from "bun:test";
import {
  COALESCE_WINDOW_MS,
  HISTORY_LIMIT,
  emptyHistory,
  historyShortcutFor,
  isOwnUndoElement,
  recordChange,
  redo,
  undo,
  type HistoryState,
  type ShortcutEventLike,
} from "./history.logic";

/** Apply a sequence of edits to a counter draft, recording each. */
function edit({
  state,
  from,
  key,
  at,
}: {
  state: HistoryState<number>;
  from: number;
  key?: string;
  at: number;
}): HistoryState<number> {
  return recordChange({ state, before: from, coalesceKey: key, now: at });
}

describe("recordChange", () => {
  it("pushes the state before each change and clears redo", () => {
    let state = emptyHistory<number>();
    state = edit({ state, from: 0, at: 0 });
    state = edit({ state, from: 1, at: 10 });
    expect(state.past).toEqual([0, 1]);
    const move = undo({ state, current: 2 })!;
    expect(move.state.future).toEqual([2]);
    const after = edit({ state: move.state, from: 1, at: 20 });
    expect(after.future).toEqual([]);
  });

  it("coalesces a typing burst in one field into one step", () => {
    let state = emptyHistory<string>();
    state = recordChange({ state, before: "", coalesceKey: "name", now: 0 });
    state = recordChange({ state, before: "a", coalesceKey: "name", now: 100 });
    state = recordChange({ state, before: "ab", coalesceKey: "name", now: 300 });
    expect(state.past).toEqual([""]);
  });

  it("starts a new step after a pause or in another field", () => {
    let state = emptyHistory<string>();
    state = recordChange({ state, before: "", coalesceKey: "name", now: 0 });
    state = recordChange({
      state,
      before: "a",
      coalesceKey: "name",
      now: COALESCE_WINDOW_MS + 1,
    });
    expect(state.past).toEqual(["", "a"]);
    state = recordChange({
      state,
      before: "ab",
      coalesceKey: "description",
      now: COALESCE_WINDOW_MS + 2,
    });
    expect(state.past).toEqual(["", "a", "ab"]);
  });

  it("never coalesces changes without a key (clicks, adds)", () => {
    let state = emptyHistory<number>();
    state = edit({ state, from: 0, at: 0 });
    state = edit({ state, from: 1, at: 1 });
    expect(state.past).toEqual([0, 1]);
  });

  it("keeps at most the limit, dropping the oldest", () => {
    let state = emptyHistory<number>();
    for (let index = 0; index < HISTORY_LIMIT + 10; index += 1) {
      state = edit({ state, from: index, at: index * 1000 });
    }
    expect(state.past).toHaveLength(HISTORY_LIMIT);
    expect(state.past[0]).toBe(10);
    expect(state.past.at(-1)).toBe(HISTORY_LIMIT + 9);
  });
});

describe("undo / redo", () => {
  it("walks back and forward through the snapshots", () => {
    let state = emptyHistory<number>();
    state = edit({ state, from: 0, at: 0 });
    state = edit({ state, from: 1, at: 1000 });
    let current = 2;

    const first = undo({ state, current })!;
    expect(first.restore).toBe(1);
    current = first.restore;
    const second = undo({ state: first.state, current })!;
    expect(second.restore).toBe(0);
    current = second.restore;
    expect(undo({ state: second.state, current })).toBeUndefined();

    const again = redo({ state: second.state, current })!;
    expect(again.restore).toBe(1);
    const last = redo({ state: again.state, current: again.restore })!;
    expect(last.restore).toBe(2);
    expect(redo({ state: last.state, current: 2 })).toBeUndefined();
    expect(last.state.past).toEqual([0, 1]);
  });

  it("ends the typing burst so the next keystroke is a new step", () => {
    let state = emptyHistory<string>();
    state = recordChange({ state, before: "", coalesceKey: "f", now: 0 });
    const back = undo({ state, current: "abc" })!;
    const next = recordChange({
      state: back.state,
      before: "",
      coalesceKey: "f",
      now: 10,
    });
    expect(next.past).toEqual([""]);
    expect(next.burst?.key).toBe("f");
  });

  it("reset is an empty history", () => {
    const state = emptyHistory<number>();
    expect(undo({ state, current: 1 })).toBeUndefined();
    expect(redo({ state, current: 1 })).toBeUndefined();
  });
});

/** A fake element for the shortcut rules. */
function element({
  tagName,
  type,
  contentEditable = false,
  inside = [],
}: {
  tagName: string;
  type?: string;
  contentEditable?: boolean;
  inside?: string[];
}) {
  return {
    tagName,
    type,
    isContentEditable: contentEditable,
    closest: (selector: string) =>
      inside.some((match) => selector.includes(match)) ? {} : null,
  } as unknown as EventTarget;
}

function key(
  overrides: Partial<ShortcutEventLike> & { key: string },
): ShortcutEventLike {
  return {
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: element({ tagName: "BUTTON" }),
    ...overrides,
  };
}

describe("historyShortcutFor", () => {
  it("maps Ctrl/Cmd+Z to undo and Shift+Z / Ctrl+Y to redo", () => {
    expect(historyShortcutFor(key({ key: "z", ctrlKey: true }))).toBe("undo");
    expect(historyShortcutFor(key({ key: "z", metaKey: true }))).toBe("undo");
    expect(historyShortcutFor(key({ key: "Z", metaKey: true, shiftKey: true }))).toBe(
      "redo",
    );
    expect(historyShortcutFor(key({ key: "y", ctrlKey: true }))).toBe("redo");
  });

  it("ignores other keys and plain or alt-modified presses", () => {
    expect(historyShortcutFor(key({ key: "z" }))).toBeUndefined();
    expect(historyShortcutFor(key({ key: "a", ctrlKey: true }))).toBeUndefined();
    expect(historyShortcutFor(key({ key: "z", ctrlKey: true, altKey: true }))).toBeUndefined();
    expect(historyShortcutFor(key({ key: "y", metaKey: true }))).toBeUndefined();
    expect(
      historyShortcutFor(key({ key: "z", ctrlKey: true, defaultPrevented: true })),
    ).toBeUndefined();
  });

  it("leaves undo to text fields, textareas, contenteditable and Monaco", () => {
    for (const target of [
      element({ tagName: "INPUT", type: "text" }),
      element({ tagName: "INPUT", type: "number" }),
      element({ tagName: "TEXTAREA" }),
      element({ tagName: "DIV", contentEditable: true }),
      element({ tagName: "DIV", inside: [".monaco-editor"] }),
    ]) {
      expect(historyShortcutFor(key({ key: "z", ctrlKey: true, target }))).toBeUndefined();
    }
  });

  it("still handles checkboxes and buttons", () => {
    const checkbox = element({ tagName: "INPUT", type: "checkbox" });
    expect(isOwnUndoElement(checkbox)).toBe(false);
    expect(historyShortcutFor(key({ key: "z", ctrlKey: true, target: checkbox }))).toBe(
      "undo",
    );
  });

  it("does nothing while focus is inside a dialog", () => {
    const inDialog = element({ tagName: "BUTTON", inside: ['[role="dialog"]'] });
    expect(
      historyShortcutFor(key({ key: "z", ctrlKey: true, target: inDialog })),
    ).toBeUndefined();
  });
});
