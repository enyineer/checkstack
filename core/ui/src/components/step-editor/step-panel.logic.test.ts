import { describe, expect, it } from "bun:test";
import {
  PANEL_DEFAULT_WIDTH,
  PANEL_KEY_STEP,
  PANEL_KEY_STEP_LARGE,
  PANEL_MAX_WIDTH,
  PANEL_MIN_WIDTH,
  PANEL_WIDTH_STORAGE_KEY,
  SHEET_SNAP_POINTS,
  clampPanelWidth,
  closeFromDepth,
  dragResize,
  keyboardResize,
  keyboardSnap,
  loadPanelWidth,
  maxPanelWidth,
  nearestSnapIndex,
  openAtDepth,
  pruneMissing,
  savePanelWidth,
  type WidthStorage,
} from "./step-panel.logic";

function memoryStorage(initial: Record<string, string> = {}): WidthStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe("panel width", () => {
  it("clamps into the min and the viewport-capped max", () => {
    expect(clampPanelWidth({ width: 100, viewportWidth: 1600 })).toBe(PANEL_MIN_WIDTH);
    expect(clampPanelWidth({ width: 500, viewportWidth: 1600 })).toBe(500);
    expect(clampPanelWidth({ width: 5000, viewportWidth: 1600 })).toBe(
      maxPanelWidth({ viewportWidth: 1600 }),
    );
    expect(maxPanelWidth({ viewportWidth: 4000 })).toBe(PANEL_MAX_WIDTH);
    expect(maxPanelWidth({ viewportWidth: 1100 })).toBe(660);
    // A tiny viewport never pushes the max below the min.
    expect(maxPanelWidth({ viewportWidth: 300 })).toBe(PANEL_MIN_WIDTH);
    expect(clampPanelWidth({ width: Number.NaN, viewportWidth: 1600 })).toBe(
      PANEL_DEFAULT_WIDTH,
    );
  });

  it("loads the remembered width, clamped, and falls back to the default", () => {
    expect(loadPanelWidth({ storage: memoryStorage(), viewportWidth: 1600 })).toBe(
      PANEL_DEFAULT_WIDTH,
    );
    expect(
      loadPanelWidth({
        storage: memoryStorage({ [PANEL_WIDTH_STORAGE_KEY]: "600" }),
        viewportWidth: 1600,
      }),
    ).toBe(600);
    expect(
      loadPanelWidth({
        storage: memoryStorage({ [PANEL_WIDTH_STORAGE_KEY]: "garbage" }),
        viewportWidth: 1600,
      }),
    ).toBe(PANEL_DEFAULT_WIDTH);
    expect(
      loadPanelWidth({
        storage: memoryStorage({ [PANEL_WIDTH_STORAGE_KEY]: "900" }),
        viewportWidth: 1100,
      }),
    ).toBe(660);
    expect(loadPanelWidth({ storage: undefined, viewportWidth: 1600 })).toBe(
      PANEL_DEFAULT_WIDTH,
    );
  });

  it("saves the width and survives a throwing storage", () => {
    const storage = memoryStorage();
    savePanelWidth({ storage, width: 512.4 });
    expect(storage.data[PANEL_WIDTH_STORAGE_KEY]).toBe("512");
    const broken: WidthStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => savePanelWidth({ storage: broken, width: 400 })).not.toThrow();
    expect(loadPanelWidth({ storage: broken, viewportWidth: 1600 })).toBe(
      PANEL_DEFAULT_WIDTH,
    );
  });

  it("resizes from the keyboard (left edge: ArrowLeft widens)", () => {
    const base = { width: 500, viewportWidth: 1600 };
    expect(keyboardResize({ ...base, key: "ArrowLeft", shiftKey: false })).toBe(
      500 + PANEL_KEY_STEP,
    );
    expect(keyboardResize({ ...base, key: "ArrowRight", shiftKey: true })).toBe(
      500 - PANEL_KEY_STEP_LARGE,
    );
    expect(keyboardResize({ ...base, key: "Home", shiftKey: false })).toBe(PANEL_MIN_WIDTH);
    expect(keyboardResize({ ...base, key: "End", shiftKey: false })).toBe(
      maxPanelWidth({ viewportWidth: 1600 }),
    );
    expect(keyboardResize({ ...base, key: "a", shiftKey: false })).toBeUndefined();
    expect(
      keyboardResize({ width: PANEL_MIN_WIDTH, viewportWidth: 1600, key: "ArrowRight", shiftKey: false }),
    ).toBe(PANEL_MIN_WIDTH);
  });

  it("drags the left edge: moving left widens, clamped", () => {
    expect(dragResize({ startX: 1000, startWidth: 400, x: 900, viewportWidth: 1600 })).toBe(500);
    expect(dragResize({ startX: 1000, startWidth: 400, x: 1300, viewportWidth: 1600 })).toBe(
      PANEL_MIN_WIDTH,
    );
  });
});

describe("bottom sheet snapping", () => {
  it("snaps to the nearest point", () => {
    expect(nearestSnapIndex({ share: 0.1 })).toBe(0);
    expect(nearestSnapIndex({ share: 0.6 })).toBe(1);
    expect(nearestSnapIndex({ share: 1 })).toBe(SHEET_SNAP_POINTS.length - 1);
  });

  it("moves between snap points from the keyboard", () => {
    expect(keyboardSnap({ key: "ArrowUp", index: 0 })).toBe(1);
    expect(keyboardSnap({ key: "ArrowUp", index: SHEET_SNAP_POINTS.length - 1 })).toBe(
      SHEET_SNAP_POINTS.length - 1,
    );
    expect(keyboardSnap({ key: "ArrowDown", index: 0 })).toBe(0);
    expect(keyboardSnap({ key: "End", index: 0 })).toBe(SHEET_SNAP_POINTS.length - 1);
    expect(keyboardSnap({ key: "x", index: 0 })).toBeUndefined();
  });
});

describe("panel selection stack", () => {
  const a = { itemId: "action:a", rowId: "a" };
  const b = { itemId: "action:b", rowId: "b" };
  const child = { itemId: "action:c", rowId: "c" };

  it("opening a row replaces its level and drops deeper levels", () => {
    let stack = openAtDepth({ stack: [], depth: 0, frame: a });
    stack = openAtDepth({ stack, depth: 1, frame: child });
    expect(stack.map((f) => f.itemId)).toEqual(["action:a", "action:c"]);
    stack = openAtDepth({ stack, depth: 0, frame: b });
    expect(stack).toEqual([b]);
  });

  it("re-opening the open row keeps its children open", () => {
    const stack = [a, child];
    expect(openAtDepth({ stack, depth: 0, frame: a })).toEqual([a]);
    expect(openAtDepth({ stack, depth: 1, frame: child })).toEqual([a, child]);
  });

  it("closing a level closes everything opened from it", () => {
    expect(closeFromDepth({ stack: [a, child], depth: 1 })).toEqual([a]);
    expect(closeFromDepth({ stack: [a, child], depth: 0 })).toEqual([]);
  });

  it("prunes a deleted item and its children", () => {
    const mounted = new Set(["action:a"]);
    expect(
      pruneMissing({ stack: [a, child], isMounted: (id) => mounted.has(id) }),
    ).toEqual([a]);
    expect(pruneMissing({ stack: [a], isMounted: () => true })).toEqual([a]);
  });

  it("remembers the width under a host-chosen storage key", () => {
    const storage = memoryStorage({ "my.key": "540" });
    expect(
      loadPanelWidth({ storage, viewportWidth: 1600, storageKey: "my.key" }),
    ).toBe(540);
    expect(loadPanelWidth({ storage, viewportWidth: 1600 })).toBe(PANEL_DEFAULT_WIDTH);
    savePanelWidth({ storage, width: 480, storageKey: "my.key" });
    expect(storage.data["my.key"]).toBe("480");
  });
});
