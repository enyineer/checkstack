import { describe, expect, it } from "bun:test";
import {
  isTypeaheadKey,
  resolveTreeKey,
  resolveViewerShortcut,
  sectionItemId,
  sectionTabDomId,
} from "./keyboard.logic";
import { flattenVisible } from "./tree.logic";

describe("sectionTabDomId", () => {
  it("matches the id Tabs renders for the section's item", () => {
    expect(sectionItemId({ viewerId: "v1", sectionId: "body" })).toBe("v1-body");
    expect(sectionTabDomId({ viewerId: "v1", sectionId: "body" })).toBe("tab-v1-body");
  });
});

const value = { alpha: { a1: 1, a2: 2 }, beta: [1], gamma: "g" };
const collapsed = flattenVisible({ value, expanded: new Set() });
const expanded = flattenVisible({ value, expanded: new Set(["$.alpha"]) });

describe("resolveTreeKey", () => {
  it("moves with Up / Down and stops at the ends", () => {
    expect(resolveTreeKey({ key: "ArrowDown", rows: collapsed, index: 0 })).toEqual({ type: "focus", index: 1 });
    expect(resolveTreeKey({ key: "ArrowDown", rows: collapsed, index: 2 })).toEqual({ type: "none" });
    expect(resolveTreeKey({ key: "ArrowUp", rows: collapsed, index: 0 })).toEqual({ type: "none" });
  });

  it("jumps with Home / End", () => {
    expect(resolveTreeKey({ key: "Home", rows: collapsed, index: 2 })).toEqual({ type: "focus", index: 0 });
    expect(resolveTreeKey({ key: "End", rows: collapsed, index: 0 })).toEqual({ type: "focus", index: 2 });
  });

  it("Right expands a closed node, then enters its first child", () => {
    expect(resolveTreeKey({ key: "ArrowRight", rows: collapsed, index: 0 })).toEqual({
      type: "expand",
      path: "$.alpha",
    });
    expect(resolveTreeKey({ key: "ArrowRight", rows: expanded, index: 0 })).toEqual({ type: "focus", index: 1 });
    expect(resolveTreeKey({ key: "ArrowRight", rows: collapsed, index: 2 })).toEqual({ type: "none" });
  });

  it("Left collapses an open node, else moves to the parent", () => {
    expect(resolveTreeKey({ key: "ArrowLeft", rows: expanded, index: 0 })).toEqual({
      type: "collapse",
      path: "$.alpha",
    });
    expect(resolveTreeKey({ key: "ArrowLeft", rows: expanded, index: 2 })).toEqual({ type: "focus", index: 0 });
    expect(resolveTreeKey({ key: "ArrowLeft", rows: collapsed, index: 0 })).toEqual({ type: "none" });
  });

  it("* expands every expandable sibling", () => {
    expect(resolveTreeKey({ key: "*", rows: collapsed, index: 2 })).toEqual({
      type: "expandSiblings",
      paths: ["$.alpha", "$.beta"],
    });
  });

  it("Enter activates", () => {
    expect(resolveTreeKey({ key: "Enter", rows: collapsed, index: 1 })).toEqual({ type: "activate", index: 1 });
  });

  it("Shift+Enter activates directly (adds the picked rule without the popover)", () => {
    expect(resolveTreeKey({ key: "Enter", rows: collapsed, index: 1, shiftKey: true })).toEqual({
      type: "activateDirect",
      index: 1,
    });
  });

  it("type-ahead finds the next key with the prefix, wrapping", () => {
    expect(resolveTreeKey({ key: "g", rows: collapsed, index: 0, typeahead: "ga" })).toEqual({
      type: "focus",
      index: 2,
    });
    expect(resolveTreeKey({ key: "a", rows: collapsed, index: 2, typeahead: "al" })).toEqual({
      type: "focus",
      index: 0,
    });
    expect(resolveTreeKey({ key: "z", rows: collapsed, index: 0, typeahead: "zz" })).toEqual({ type: "none" });
  });

  it("focuses the first row when the index is stale", () => {
    expect(resolveTreeKey({ key: "ArrowDown", rows: collapsed, index: 99 })).toEqual({ type: "focus", index: 0 });
    expect(resolveTreeKey({ key: "ArrowDown", rows: [], index: 0 })).toEqual({ type: "none" });
  });
});

describe("isTypeaheadKey", () => {
  it("accepts single printable characters only", () => {
    expect(isTypeaheadKey("a")).toBe(true);
    expect(isTypeaheadKey("*")).toBe(false);
    expect(isTypeaheadKey(" ")).toBe(false);
    expect(isTypeaheadKey("ArrowDown")).toBe(false);
  });
});

describe("resolveViewerShortcut", () => {
  const base = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, inTextField: false };
  it("maps the documented keys", () => {
    expect(resolveViewerShortcut({ ...base, key: "/" })).toEqual({ type: "focusFilter" });
    expect(resolveViewerShortcut({ ...base, key: "e" })).toEqual({ type: "expandAll" });
    expect(resolveViewerShortcut({ ...base, key: "E", shiftKey: true })).toEqual({ type: "collapseAll" });
    expect(resolveViewerShortcut({ ...base, key: "c" })).toEqual({ type: "copyPath" });
    expect(resolveViewerShortcut({ ...base, key: "C", shiftKey: true })).toEqual({ type: "copyValue" });
    expect(resolveViewerShortcut({ ...base, key: "n" })).toEqual({ type: "nextFailing" });
    expect(resolveViewerShortcut({ ...base, key: "N", shiftKey: true })).toEqual({ type: "previousFailing" });
    expect(resolveViewerShortcut({ ...base, key: "3" })).toEqual({ type: "selectSection", index: 2 });
    expect(resolveViewerShortcut({ ...base, key: "r" })).toEqual({ type: "runAgain" });
    expect(resolveViewerShortcut({ ...base, key: "?" })).toEqual({ type: "help" });
    expect(resolveViewerShortcut({ ...base, key: "7" })).toBeUndefined();
  });

  it("ignores keys while typing or with modifiers", () => {
    expect(resolveViewerShortcut({ ...base, key: "e", inTextField: true })).toBeUndefined();
    expect(resolveViewerShortcut({ ...base, key: "c", metaKey: true })).toBeUndefined();
    expect(resolveViewerShortcut({ ...base, key: "r", ctrlKey: true })).toBeUndefined();
  });
});
