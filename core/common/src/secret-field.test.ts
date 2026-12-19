import { describe, expect, it } from "bun:test";
import {
  AUTOMATION_SECRET_MARKER_PREFIX,
  SECRET_CLEAR_SENTINEL,
  isSecretClearSentinel,
  isStoredSecretMarker,
} from "./secret-field";

describe("isSecretClearSentinel", () => {
  it("recognizes the exact sentinel", () => {
    expect(isSecretClearSentinel(SECRET_CLEAR_SENTINEL)).toBe(true);
  });

  it("rejects ordinary secret values and blanks", () => {
    expect(isSecretClearSentinel("")).toBe(false);
    expect(isSecretClearSentinel("hunter2")).toBe(false);
    expect(isSecretClearSentinel("${{ secrets.TOKEN }}")).toBe(false);
    expect(isSecretClearSentinel(undefined)).toBe(false);
    expect(isSecretClearSentinel(null)).toBe(false);
  });

  it("does not collide after trimming (leading NUL is not whitespace)", () => {
    // The value must survive a `.trim()`-based emptiness check unchanged so it
    // is never mistaken for a blank keep-existing field.
    expect(SECRET_CLEAR_SENTINEL.trim()).toBe(SECRET_CLEAR_SENTINEL);
    expect(SECRET_CLEAR_SENTINEL.length).toBeGreaterThan(0);
  });
});

describe("isStoredSecretMarker", () => {
  it("recognizes an automation stored-secret marker only", () => {
    expect(isStoredSecretMarker(`${AUTOMATION_SECRET_MARKER_PREFIX}tok:token`)).toBe(true);
    expect(isStoredSecretMarker("typed value")).toBe(false);
    expect(isStoredSecretMarker("${{ secrets.X }}")).toBe(false);
    expect(isStoredSecretMarker(undefined)).toBe(false);
  });
});
