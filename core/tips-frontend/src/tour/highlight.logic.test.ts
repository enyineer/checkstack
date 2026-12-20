import { describe, expect, it } from "bun:test";
import {
  EXPLICIT_GIVE_UP_AFTER_MS,
  GIVE_UP_AFTER_MS,
  giveUpDelay,
  sameBox,
  shouldRequestReveal,
} from "./highlight.logic";

describe("shouldRequestReveal", () => {
  const base = {
    anchor: "nav:route:incident.list",
    found: false,
    explicit: true,
    alreadyRequested: false,
  };
  it("asks the shell once, for a missing nav entry, on an explicit request", () => {
    expect(shouldRequestReveal(base)).toBe(true);
    expect(shouldRequestReveal({ ...base, alreadyRequested: true })).toBe(false);
  });
  it("never opens the drawer for an automatic look", () => {
    expect(shouldRequestReveal({ ...base, explicit: false })).toBe(false);
  });
  it("does nothing when the entry is already visible", () => {
    expect(shouldRequestReveal({ ...base, found: true })).toBe(false);
  });
  it("leaves page anchors to the page", () => {
    expect(shouldRequestReveal({ ...base, anchor: "incident.create" })).toBe(false);
  });
});

describe("giveUpDelay", () => {
  it("answers an explicit request sooner than a passive look", () => {
    expect(giveUpDelay({ explicit: true })).toBe(EXPLICIT_GIVE_UP_AFTER_MS);
    expect(giveUpDelay({ explicit: false })).toBe(GIVE_UP_AFTER_MS);
    expect(EXPLICIT_GIVE_UP_AFTER_MS).toBeLessThan(GIVE_UP_AFTER_MS);
  });
});

describe("sameBox", () => {
  const box = { top: 1, left: 2, width: 3, height: 4 };
  it("compares all four sides", () => {
    expect(sameBox({ a: box, b: { ...box } })).toBe(true);
    expect(sameBox({ a: box, b: { ...box, left: 9 } })).toBe(false);
  });
});
