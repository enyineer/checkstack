import { describe, expect, it } from "bun:test";
import { dockAfterShow, dockAfterStatus } from "./dock.logic";

describe("dockAfterShow", () => {
  it("folds the bottom dock so it does not cover what it points at", () => {
    expect(dockAfterShow({ presentation: "bottom-dock" })).toBe(true);
  });
  it("leaves a docked column and a sheet alone", () => {
    expect(dockAfterShow({ presentation: "docked" })).toBe(false);
    expect(dockAfterShow({ presentation: "sheet" })).toBe(false);
  });
});

describe("dockAfterStatus", () => {
  it("re-opens the dock when nothing was found, so the message is visible", () => {
    expect(
      dockAfterStatus({ presentation: "bottom-dock", status: "missing" }),
    ).toBe(false);
  });
  it("keeps it folded while the ring is showing", () => {
    expect(
      dockAfterStatus({ presentation: "bottom-dock", status: "found" }),
    ).toBeUndefined();
  });
  it("never touches other presentations", () => {
    expect(
      dockAfterStatus({ presentation: "docked", status: "missing" }),
    ).toBeUndefined();
  });
});
