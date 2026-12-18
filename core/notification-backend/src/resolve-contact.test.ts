import { type NotificationContactResolution } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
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
  it('user-config: a missing field resolves to nothing, not the literal "undefined"', async () => {
    expect(
      await resolveContact({
        userId: "u1",
        strategy: strategy({ type: "user-config", field: "chatId" }),
        userEmail: "jane@acme.com",
        userPreference: { userConfig: {} },
      }),
    ).toBeUndefined();
    expect(
      await resolveContact({
        userId: "u1",
        strategy: strategy({ type: "user-config", field: "chatId" }),
        userPreference: { userConfig: { chatId: null } },
      }),
    ).toBeUndefined();
  });

  it("user-config: returns the saved field", async () => {
    expect(
      await resolveContact({
        userId: "u1",
        strategy: strategy({ type: "user-config", field: "chatId" }),
        userPreference: { userConfig: { chatId: 4242 } },
      }),
    ).toBe("4242");
  });

  it("user-config with fallbackToEmail: a user without settings resolves to their email", async () => {
    const backstage = strategy({
      type: "user-config",
      field: "entityRef",
      fallbackToEmail: true,
    });
    expect(
      await resolveContact({
        userId: "u1",
        strategy: backstage,
        userEmail: "jane@acme.com",
      }),
    ).toBe("jane@acme.com");
    expect(
      await resolveContact({
        userId: "u1",
        strategy: backstage,
        userEmail: "jane@acme.com",
        userPreference: { userConfig: { entityRef: "user:default/jane" } },
      }),
    ).toBe("user:default/jane");
    expect(
      await resolveContact({ userId: "u1", strategy: backstage }),
    ).toBeUndefined();
  });

  it("auth-email and oauth-link reject empty values", async () => {
    expect(
      await resolveContact({
        userId: "u1",
        strategy: strategy({ type: "auth-email" }),
        userEmail: "",
      }),
    ).toBeUndefined();
    expect(
      await resolveContact({
        userId: "u1",
        strategy: strategy({ type: "oauth-link" }),
        userPreference: { externalId: null },
      }),
    ).toBeUndefined();
    expect(
      await resolveContact({
        userId: "u1",
        strategy: strategy({ type: "oauth-link" }),
        userPreference: { externalId: "U1" },
      }),
    ).toBe("U1");
  });

  it("custom: the channel resolves the contact itself and a placeholder is still rejected", async () => {
    const custom = strategy({
      type: "custom",
      resolve: ({ user, preference }) =>
        preference?.userConfig?.handle === "none"
          ? "undefined"
          : `${user.userId}:${user.email ?? "-"}:${String(preference?.externalId ?? "-")}`,
    });
    expect(
      await resolveContact({
        strategy: custom,
        userId: "u1",
        userEmail: "jane@acme.com",
        userPreference: { externalId: "X1" },
      }),
    ).toBe("u1:jane@acme.com:X1");
    expect(
      await resolveContact({
        strategy: custom,
        userId: "u1",
        userPreference: { userConfig: { handle: "none" } },
      }),
    ).toBeUndefined();
  });
});
