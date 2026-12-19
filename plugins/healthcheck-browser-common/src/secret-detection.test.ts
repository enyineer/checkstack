import { describe, expect, it } from "bun:test";

import {
  detectSensitiveFill,
  looksLikePasswordField,
  looksLikeToken,
} from "./secret-detection";

describe("looksLikeToken", () => {
  const tokens = [
    "sk_example_NOT_A_REAL_KEY_00000",
    "ghp_16C7e42F292c6912E7710c838347Ae178B4a",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
    "AKIAIOSFODNN7EXAMPLE",
    "d41d8cd98f00b204e9800998ecf8427e",
    "Bearer abcdefghijklmnopqrstuv",
    "x8Kq2Lm9Zp4Rt7Vw1Yb3Nc6",
  ];
  for (const value of tokens) {
    it(`flags ${value.slice(0, 14)}...`, () => {
      expect(looksLikeToken({ value })).toBe(true);
    });
  }

  const plain = [
    "alice@example.com",
    "https://example.com/some/long/path/here",
    "correct horse battery staple",
    "short",
    "ultrabook",
    "${{ secrets.API_KEY_123456789012 }}",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "ThisIsAPlainLongWordWithoutDigits",
  ];
  for (const value of plain) {
    it(`leaves ${value.slice(0, 20)}`, () => {
      expect(looksLikeToken({ value })).toBe(false);
    });
  }
});

describe("looksLikePasswordField", () => {
  it("matches password-like hints in several languages", () => {
    for (const hint of ["Password", "Passwort", "new_password", "input[type=\"password\"]", "API key", "Token", "PIN", "Contraseña", "pwd"]) {
      expect(looksLikePasswordField({ hints: [hint] })).toBe(true);
    }
  });
  it("ignores ordinary fields", () => {
    for (const hint of ["Email", "Search", "Passenger name", "Company", undefined]) {
      expect(looksLikePasswordField({ hints: [hint] })).toBe(false);
    }
  });
});

describe("detectSensitiveFill", () => {
  it("returns the reason", () => {
    expect(detectSensitiveFill({ value: "x", hints: ["Password"] })).toBe("password-field");
    expect(detectSensitiveFill({ value: "sk_example_NOT_A_REAL_KEY_00000", hints: ["Notes"] })).toBe("token-like-value");
    expect(detectSensitiveFill({ value: "hello", hints: ["Search"] })).toBeUndefined();
  });
  it("never flags a value that already references a secret", () => {
    expect(detectSensitiveFill({ value: "${{ secrets.PW }}", hints: ["Password"] })).toBeUndefined();
  });
});
