import { describe, expect, it } from "bun:test";
import { wallZoom } from "./kiosk";

describe("wallZoom", () => {
  it("grows with the screen, so a TV is readable from across a room", () => {
    expect(wallZoom({ width: 390 })).toBe(1);
    expect(wallZoom({ width: 1280 })).toBe(1);
    expect(wallZoom({ width: 1920 })).toBe(1.5);
    expect(wallZoom({ width: 3840 })).toBe(3);
    expect(wallZoom({ width: 100_000 })).toBe(4);
  });
});
