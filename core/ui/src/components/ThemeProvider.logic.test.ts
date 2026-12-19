import { describe, expect, test } from "bun:test";
import {
  createRootThemeArbiter,
  parseStoredTheme,
  resolveTheme,
} from "./ThemeProvider.logic";

describe("createRootThemeArbiter (forcedTheme)", () => {
  test("a forced theme wins and restores the user's theme on exit", () => {
    const arbiter = createRootThemeArbiter({ initial: "light" });
    expect(arbiter.setBase("light")).toBe("light");
    expect(arbiter.pushForced("dark")).toBe("dark");
    // The stored preference arriving while forced is remembered, not painted.
    expect(arbiter.setBase("light")).toBeUndefined();
    expect(arbiter.popForced()).toBe("light");
  });

  test("a base change while forced is what comes back", () => {
    const arbiter = createRootThemeArbiter({ initial: "dark" });
    arbiter.pushForced("dark");
    arbiter.setBase("light");
    expect(arbiter.popForced()).toBe("light");
  });
});

describe("resolveTheme", () => {
  test("an explicit choice ignores the OS preference entirely", () => {
    expect(resolveTheme({ theme: "light", systemPrefersDark: true })).toBe(
      "light",
    );
    expect(resolveTheme({ theme: "dark", systemPrefersDark: false })).toBe(
      "dark",
    );
  });

  test("system follows the OS preference in both directions", () => {
    expect(resolveTheme({ theme: "system", systemPrefersDark: true })).toBe(
      "dark",
    );
    expect(resolveTheme({ theme: "system", systemPrefersDark: false })).toBe(
      "light",
    );
  });

  test("the same stored choice resolves differently as the OS flips", () => {
    // This is the whole point of Auto: one persisted value, two outcomes.
    const theme = "system" as const;
    expect(resolveTheme({ theme, systemPrefersDark: false })).toBe("light");
    expect(resolveTheme({ theme, systemPrefersDark: true })).toBe("dark");
  });
});

describe("parseStoredTheme", () => {
  test("accepts every valid stored theme, system included", () => {
    for (const value of ["light", "dark", "system"] as const) {
      expect(parseStoredTheme({ value, fallback: "light" })).toBe(value);
    }
  });

  test("falls back when nothing is stored", () => {
    expect(parseStoredTheme({ value: null, fallback: "system" })).toBe("system");
  });

  test("falls back on an unrecognised value rather than trusting it", () => {
    // localStorage is user-writable; a bogus value must not reach the <html>
    // class list.
    expect(parseStoredTheme({ value: "neon", fallback: "system" })).toBe(
      "system",
    );
    expect(parseStoredTheme({ value: "", fallback: "dark" })).toBe("dark");
  });
});
