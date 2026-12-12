import { describe, expect, it } from "bun:test";
import {
  MIN_DRAWER_PX,
  MIN_EDITOR_PX,
  MIN_RESULT_PX,
  resultAreaHeight,
  clampDrawerHeight,
  defaultDrawerHeight,
  heightFromKey,
  heightFromPointer,
  maxDrawerHeight,
} from "./test-drawer.logic";

// Regression (final UX critique H4): at 1280x900 the fixed 45vh drawer left
// about 100px for the result.
describe("test drawer sizing", () => {
  it("starts with a usable result area at laptop heights and can grow to nearly all of it", () => {
    expect(defaultDrawerHeight({ viewportHeight: 900 })).toBe(410);
    expect(maxDrawerHeight({ viewportHeight: 900 })).toBe(804);
  });

  // Regression (UX re-check H4): at 1280x720 the 40% default left about 100px
  // of result, three lines of the JSON body.
  it("leaves a usable result AND a usable editor at 720 and 900", () => {
    for (const viewportHeight of [720, 768, 800, 900]) {
      const height = defaultDrawerHeight({ viewportHeight });
      expect(resultAreaHeight({ height })).toBeGreaterThanOrEqual(MIN_RESULT_PX);
      expect(viewportHeight - height).toBeGreaterThanOrEqual(MIN_EDITOR_PX);
    }
  });

  it("uses 40% on a tall screen", () => {
    expect(defaultDrawerHeight({ viewportHeight: 1400 })).toBe(560);
  });

  it("gives the editor its room first on a short screen", () => {
    expect(defaultDrawerHeight({ viewportHeight: 600 })).toBe(600 - MIN_EDITOR_PX);
  });

  it("never shrinks below its controls, even in a tiny viewport", () => {
    expect(defaultDrawerHeight({ viewportHeight: 400 })).toBe(MIN_DRAWER_PX);
    expect(clampDrawerHeight({ requested: 10, viewportHeight: 900 })).toBe(MIN_DRAWER_PX);
    expect(maxDrawerHeight({ viewportHeight: 200 })).toBe(MIN_DRAWER_PX);
  });

  it("follows the dragged top edge, clamped", () => {
    expect(heightFromPointer({ pointerY: 300, viewportHeight: 900 })).toBe(600);
    expect(heightFromPointer({ pointerY: 0, viewportHeight: 900 })).toBe(804);
    expect(heightFromPointer({ pointerY: 890, viewportHeight: 900 })).toBe(MIN_DRAWER_PX);
  });

  it("resizes from the keyboard", () => {
    expect(heightFromKey({ key: "ArrowUp", height: 360, viewportHeight: 900 })).toBe(400);
    expect(heightFromKey({ key: "ArrowDown", height: 360, viewportHeight: 900 })).toBe(320);
    expect(heightFromKey({ key: "Home", height: 360, viewportHeight: 900 })).toBe(MIN_DRAWER_PX);
    expect(heightFromKey({ key: "End", height: 360, viewportHeight: 900 })).toBe(804);
    expect(heightFromKey({ key: "a", height: 360, viewportHeight: 900 })).toBeUndefined();
  });
});
