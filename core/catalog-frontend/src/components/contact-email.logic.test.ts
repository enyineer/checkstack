import { describe, expect, it } from "bun:test";
import { isPlausibleEmail } from "./contact-email.logic";

const ORIGINAL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

describe("isPlausibleEmail", () => {
  it("accepts ordinary addresses and rejects malformed ones", () => {
    expect(isPlausibleEmail({ email: "ops@example.com" })).toBe(true);
    expect(isPlausibleEmail({ email: "a.b+c@mail.example.co.uk" })).toBe(true);
    expect(isPlausibleEmail({ email: "ops@example" })).toBe(false);
    expect(isPlausibleEmail({ email: "ops@.com" })).toBe(false);
    expect(isPlausibleEmail({ email: "ops@example." })).toBe(false);
    expect(isPlausibleEmail({ email: "@example.com" })).toBe(false);
    expect(isPlausibleEmail({ email: "a@b@c.d" })).toBe(false);
    expect(isPlausibleEmail({ email: "a b@c.d" })).toBe(false);
    expect(isPlausibleEmail({ email: "" })).toBe(false);
  });

  it("matches the regex it replaces", () => {
    const alphabet = ["a", ".", "@", " ", "\t", "b"];
    const inputs: string[] = [""];
    for (let length = 1; length <= 6; length++) {
      const next: string[] = [];
      for (const prefix of inputs.filter((input) => input.length === length - 1)) {
        for (const char of alphabet) next.push(prefix + char);
      }
      inputs.push(...next);
    }
    for (const email of inputs) {
      expect(isPlausibleEmail({ email })).toBe(ORIGINAL.test(email));
    }
  });

  it("is linear on a long dotless domain", () => {
    const email = `a@${"b".repeat(100_000)}@`;
    const start = performance.now();
    expect(isPlausibleEmail({ email })).toBe(false);
    expect(isPlausibleEmail({ email: `a@${"b".repeat(100_000)}` })).toBe(false);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
