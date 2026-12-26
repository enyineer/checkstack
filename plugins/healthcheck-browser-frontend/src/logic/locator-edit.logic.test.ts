import { describe, expect, it } from "bun:test";
import {
  activeStrategy,
  addFallback,
  joinTarget,
  moveFallback,
  promoteFallback,
  replacePrimary,
  setNarrowing,
  setStrategyValue,
  splitTarget,
  strategyValue,
  switchStrategy,
  supportsExact,
} from "./locator-edit.logic";

describe("switchStrategy", () => {
  it("carries the typed text over and keeps the narrowing", () => {
    const next = switchStrategy({ locator: { role: "button", name: "Sign in", nth: 1 }, to: "text" });
    expect(next).toEqual({ text: "Sign in", nth: 1 });
  });

  it("starts a role at button and keeps the text as its name", () => {
    expect(switchStrategy({ locator: { label: "Email" }, to: "role" })).toEqual({ role: "button", name: "Email" });
  });

  it("drops exact where the strategy cannot be exact", () => {
    expect(switchStrategy({ locator: { text: "x", exact: true }, to: "css" })).toEqual({ css: "x" });
    expect(supportsExact({ strategy: "css" })).toBe(false);
    expect(supportsExact({ strategy: "label" })).toBe(true);
  });

  it("keeps an empty value so the strategy stays chosen", () => {
    const next = switchStrategy({ locator: { role: "button" }, to: "label" });
    expect(next).toEqual({ label: "" });
    expect(activeStrategy({ locator: next })).toBe("label");
  });

  it("is a no-op for the same strategy", () => {
    const locator = { role: "link", name: "Docs" };
    expect(switchStrategy({ locator, to: "role" })).toBe(locator);
  });
});

describe("editing values", () => {
  it("reads and writes the strategy text", () => {
    expect(strategyValue({ locator: { role: "button", name: "Go" }, strategy: "role" })).toBe("Go");
    expect(setStrategyValue({ locator: { role: "button", name: "Go" }, strategy: "role", value: "" })).toEqual({ role: "button" });
    expect(setStrategyValue({ locator: { css: "a" }, strategy: "css", value: "main a" })).toEqual({ css: "main a" });
  });

  it("sets and clears narrowing", () => {
    expect(setNarrowing({ locator: { css: "a" }, field: "nth", value: 2 })).toEqual({ css: "a", nth: 2 });
    expect(setNarrowing({ locator: { css: "a", nth: 2 }, field: "nth", value: undefined })).toEqual({ css: "a" });
    expect(setNarrowing({ locator: { text: "a" }, field: "exact", value: true })).toEqual({ text: "a", exact: true });
    expect(setNarrowing({ locator: { text: "a", exact: true }, field: "exact", value: false })).toEqual({ text: "a" });
    expect(setNarrowing({ locator: { text: "a", hasText: "b" }, field: "hasText", value: "" })).toEqual({ text: "a" });
  });
});

describe("fallback chain", () => {
  const target = joinTarget({ primary: { label: "Email" }, fallbacks: [{ css: "#email" }, { xpath: "//input" }] });

  it("splits and rebuilds", () => {
    expect(splitTarget({ target })).toEqual({ primary: { label: "Email" }, fallbacks: [{ css: "#email" }, { xpath: "//input" }] });
    expect(joinTarget({ primary: { label: "x" }, fallbacks: [] })).toEqual({ label: "x" });
  });

  it("reorders within the bounds", () => {
    const fallbacks = [{ css: "a" }, { css: "b" }, { css: "c" }];
    expect(moveFallback({ fallbacks, index: 2, direction: -1 })).toEqual([{ css: "a" }, { css: "c" }, { css: "b" }]);
    expect(moveFallback({ fallbacks, index: 0, direction: -1 })).toEqual(fallbacks);
    expect(moveFallback({ fallbacks, index: 2, direction: 1 })).toEqual(fallbacks);
  });

  it("promotes a fallback and keeps the old primary as the first fallback", () => {
    expect(promoteFallback({ target, index: 1 })).toEqual({
      xpath: "//input",
      fallbacks: [{ label: "Email" }, { css: "#email" }],
    });
  });

  it("adds a fallback once and caps the chain at 8", () => {
    expect(addFallback({ target, locator: { css: "#email" } })).toBe(target);
    expect(addFallback({ target, locator: { text: "Email" } }).fallbacks).toHaveLength(3);
    let full = joinTarget({ primary: { css: "p" }, fallbacks: [] });
    for (let i = 0; i < 12; i += 1) full = addFallback({ target: full, locator: { css: `x${i}` } });
    expect(full.fallbacks).toHaveLength(8);
  });

  it("replaces the primary with a suggestion and keeps the other fallbacks", () => {
    expect(replacePrimary({ target, locator: { role: "textbox", name: "Email" } })).toEqual({
      role: "textbox",
      name: "Email",
      fallbacks: [{ css: "#email" }, { xpath: "//input" }],
    });
    expect(replacePrimary({ target, locator: { css: "#email" } })).toEqual({ css: "#email", fallbacks: [{ xpath: "//input" }] });
  });
});
