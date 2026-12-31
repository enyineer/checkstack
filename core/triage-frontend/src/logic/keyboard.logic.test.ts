import { describe, expect, it } from "bun:test";
import {
  isTypingTarget,
  moveActiveRow,
  reconcileActiveRow,
  rowTabIndex,
  shortcutForKey,
} from "./keyboard.logic";

const free = { typing: false, dialogOpen: false };
const press = (
  key: string,
  overrides: Partial<{
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    environment: { typing: boolean; dialogOpen: boolean };
  }> = {},
) =>
  shortcutForKey({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    environment: free,
    ...overrides,
  });

describe("shortcutForKey", () => {
  it("maps the documented keys", () => {
    expect(press("j")).toBe("next");
    expect(press("ArrowDown")).toBe("next");
    expect(press("k")).toBe("previous");
    expect(press("ArrowUp")).toBe("previous");
    expect(press("Enter")).toBe("open");
    expect(press("x")).toBe("expand");
    expect(press("a")).toBe("acknowledge");
    expect(press("s")).toBe("snooze");
    expect(press("?")).toBe("help");
    expect(press("q")).toBeNull();
  });

  it("is inactive while typing", () => {
    expect(press("j", { environment: { typing: true, dialogOpen: false } })).toBeNull();
  });

  it("is inactive while a dialog is open", () => {
    expect(press("?", { environment: { typing: false, dialogOpen: true } })).toBeNull();
  });

  it("leaves modifier combinations to the command palette and the browser", () => {
    expect(press("k", { metaKey: true })).toBeNull();
    expect(press("k", { ctrlKey: true })).toBeNull();
    expect(press("s", { altKey: true })).toBeNull();
  });
});

describe("moveActiveRow", () => {
  const ids = ["a", "b", "c"];
  it("starts at the first row going down and the last going up", () => {
    expect(moveActiveRow({ ids, activeId: null, direction: "next" })).toBe("a");
    expect(moveActiveRow({ ids, activeId: null, direction: "previous" })).toBe("c");
  });
  it("moves and stops at the ends", () => {
    expect(moveActiveRow({ ids, activeId: "a", direction: "next" })).toBe("b");
    expect(moveActiveRow({ ids, activeId: "c", direction: "next" })).toBe("c");
    expect(moveActiveRow({ ids, activeId: "a", direction: "previous" })).toBe("a");
  });
  it("has nowhere to go without rows, and restarts from an unknown row", () => {
    expect(moveActiveRow({ ids: [], activeId: null, direction: "next" })).toBeNull();
    expect(moveActiveRow({ ids, activeId: "gone", direction: "next" })).toBe("a");
  });
});

describe("reconcileActiveRow / rowTabIndex", () => {
  it("drops an active row that is no longer listed", () => {
    expect(reconcileActiveRow({ ids: ["a"], activeId: "b" })).toBeNull();
    expect(reconcileActiveRow({ ids: ["a"], activeId: "a" })).toBe("a");
  });
  it("makes exactly one row tabbable (roving tabindex)", () => {
    const ids = ["a", "b", "c"];
    expect(ids.map((id) => rowTabIndex({ id, ids, activeId: null }))).toEqual([0, -1, -1]);
    expect(ids.map((id) => rowTabIndex({ id, ids, activeId: "b" }))).toEqual([-1, 0, -1]);
    expect(ids.map((id) => rowTabIndex({ id, ids, activeId: "zzz" }))).toEqual([0, -1, -1]);
  });
});

describe("isTypingTarget", () => {
  it("recognizes form fields and editable content", () => {
    expect(isTypingTarget({ tagName: "INPUT", isContentEditable: false })).toBe(true);
    expect(isTypingTarget({ tagName: "TEXTAREA", isContentEditable: false })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "BUTTON", isContentEditable: false })).toBe(false);
    expect(isTypingTarget({ tagName: undefined, isContentEditable: false })).toBe(false);
  });
});
