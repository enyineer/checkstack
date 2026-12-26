import { describe, expect, it } from "bun:test";
import { planReveal, revealEndsOnDrawerChange } from "./shell-navigation.logic";

describe("planReveal", () => {
  it("opens the closed drawer on a phone", () => {
    expect(
      planReveal({
        anchor: "nav:route:incident.list",
        drawerLayout: true,
        drawerOpen: false,
      }),
    ).toEqual({ request: true, openDrawer: true });
  });
  it("does not reopen an open drawer", () => {
    expect(
      planReveal({ anchor: "nav:node:systems", drawerLayout: true, drawerOpen: true }),
    ).toEqual({ request: true, openDrawer: false });
  });
  it("only unfolds on a docked sidebar (tablet, desktop)", () => {
    expect(
      planReveal({
        anchor: "nav:route:incident.list",
        drawerLayout: false,
        drawerOpen: false,
      }),
    ).toEqual({ request: true, openDrawer: false });
  });
  it("ignores anchors that are not navigation", () => {
    expect(
      planReveal({ anchor: "incident.create", drawerLayout: true, drawerOpen: false }),
    ).toEqual({ request: false, openDrawer: false });
  });
});

describe("revealEndsOnDrawerChange", () => {
  it("ends when the drawer closes, not when it opens", () => {
    expect(revealEndsOnDrawerChange({ open: false })).toBe(true);
    expect(revealEndsOnDrawerChange({ open: true })).toBe(false);
  });
});
