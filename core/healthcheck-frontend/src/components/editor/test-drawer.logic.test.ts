import { describe, expect, it } from "bun:test";
import {
  MIN_DRAWER_PX,
  clampDrawerHeight,
  defaultDrawerHeight,
  heightFromKey,
  heightFromPointer,
  maxDrawerHeight,
} from "./test-drawer.logic";

// Regression (final UX critique H4): at 1280x900 the fixed 45vh drawer left
// about 100px for the result.
describe("test drawer sizing", () => {
  it("starts at 40% of a laptop viewport and can grow to nearly all of it", () => {
    expect(defaultDrawerHeight({ viewportHeight: 900 })).toBe(360);
    expect(maxDrawerHeight({ viewportHeight: 900 })).toBe(804);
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
