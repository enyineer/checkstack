import { describe, expect, it } from "bun:test";
import type { NotificationContactResolution } from "@checkstack/backend-api";
import { resolveContact, toUsableContact } from "./resolve-contact";

const strategy = (contactResolution: NotificationContactResolution) => ({
  contactResolution,
});

describe("toUsableContact", () => {
  it("keeps real strings and finite numbers", () => {
    expect(toUsableContact("U123")).toBe("U123");
    expect(toUsableContact("  -100123  ")).toBe("-100123");
    expect(toUsableContact(-100_123)).toBe("-100123");
  });

  it("never turns a missing or non-scalar value into an address", () => {
    for (const value of [
      undefined,
      null,
      "",
      "   ",
      Number.NaN,
      Number.POSITIVE_INFINITY,
      {},
      [],
      true,
      "undefined",
      "null",
      "NULL",
      "[object Object]",
    ]) {
      expect(toUsableContact(value)).toBeUndefined();
    }
  });
});

describe("resolveContact", () => {
  it('user-config: a missing field resolves to nothing, not the literal "undefined"', () => {
    expect(
      resolveContact({
        strategy: strategy({ type: "user-config", field: "chatId" }),
        userEmail: "jane@acme.com",
        userPreference: { userConfig: {} },
      }),
    ).toBeUndefined();
    expect(
      resolveContact({
        strategy: strategy({ type: "user-config", field: "chatId" }),
        userPreference: { userConfig: { chatId: null } },
      }),
    ).toBeUndefined();
  });

  it("user-config: returns the saved field", () => {
    expect(
      resolveContact({
        strategy: strategy({ type: "user-config", field: "chatId" }),
        userPreference: { userConfig: { chatId: 4242 } },
      }),
    ).toBe("4242");
  });

  it("user-config with fallbackToEmail: a user without settings resolves to their email", () => {
    const backstage = strategy({
      type: "user-config",
      field: "entityRef",
      fallbackToEmail: true,
    });
    expect(
      resolveContact({ strategy: backstage, userEmail: "jane@acme.com" }),
    ).toBe("jane@acme.com");
    expect(
      resolveContact({
        strategy: backstage,
        userEmail: "jane@acme.com",
        userPreference: { userConfig: { entityRef: "user:default/jane" } },
      }),
    ).toBe("user:default/jane");
    expect(resolveContact({ strategy: backstage })).toBeUndefined();
  });

  it("auth-email and oauth-link reject empty values", () => {
    expect(
      resolveContact({
        strategy: strategy({ type: "auth-email" }),
        userEmail: "",
      }),
    ).toBeUndefined();
    expect(
      resolveContact({
        strategy: strategy({ type: "oauth-link" }),
        userPreference: { externalId: null },
      }),
    ).toBeUndefined();
    expect(
      resolveContact({
        strategy: strategy({ type: "oauth-link" }),
        userPreference: { externalId: "U1" },
      }),
    ).toBe("U1");
  });
});
