import { describe, expect, it } from "bun:test";
import {
  USER_PAGE_SIZE,
  contactFormErrors,
  isPlausibleEmail,
  pageOfUsers,
} from "./contact-email.logic";

describe("contactFormErrors", () => {
  it("asks for a user and an address instead of a toast", () => {
    expect(contactFormErrors({ userId: "", email: " " })).toEqual({
      user: "Choose a user.",
      email: "Enter an email address.",
    });
  });

  it("rejects a malformed address", () => {
    expect(contactFormErrors({ userId: "u1", email: "ops@example" }).email).toBeDefined();
  });

  it("is empty for a valid draft", () => {
    expect(contactFormErrors({ userId: "u1", email: "ops@example.com" })).toEqual({});
  });
});

describe("pageOfUsers", () => {
  const users = Array.from({ length: USER_PAGE_SIZE + 2 }, (_, index) => ({
    id: `u${index}`,
    name: `User ${index}`,
    email: `u${index}@example.com`,
  }));

  it("leaves existing contacts out before paging", () => {
    const page = pageOfUsers({ users, excludeIds: new Set(["u0", "u1"]), offset: 0 });
    expect(page.items).toHaveLength(USER_PAGE_SIZE);
    expect(page.items[0]).toEqual({ id: "u2", name: "User 2 (u2@example.com)" });
    expect(page.hasMore).toBe(false);
  });

  it("reports more when the search returned another page", () => {
    expect(pageOfUsers({ users, excludeIds: new Set(), offset: 0 }).hasMore).toBe(true);
  });
});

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
