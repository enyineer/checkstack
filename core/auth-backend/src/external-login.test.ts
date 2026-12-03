import { describe, expect, it } from "bun:test";
import { decideExternalLogin } from "./external-login";

describe("decideExternalLogin", () => {
  it("logs in the owner of an existing (provider, accountId) account - setting off", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: "u1",
        emailMatchUserId: "u2",
        emailMatchHasProviderAccount: false,
        linkExistingAccountsByEmail: false,
      }),
    ).toEqual({ kind: "existing-account", userId: "u1" });
  });

  it("logs in an e-mail match that already has an account for this provider - setting off", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: undefined,
        emailMatchUserId: "u2",
        emailMatchHasProviderAccount: true,
        linkExistingAccountsByEmail: false,
      }),
    ).toEqual({ kind: "existing-account", userId: "u2" });
  });

  it("links an e-mail match without a provider account when linking is enabled", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: undefined,
        emailMatchUserId: "u2",
        emailMatchHasProviderAccount: false,
        linkExistingAccountsByEmail: true,
      }),
    ).toEqual({ kind: "link-by-email", userId: "u2" });
  });

  it("refuses to link an e-mail match when linking is disabled (takeover guard)", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: undefined,
        emailMatchUserId: "victim",
        emailMatchHasProviderAccount: false,
        linkExistingAccountsByEmail: false,
      }),
    ).toEqual({ kind: "refuse-link" });
  });

  it("creates a new user when nothing matches", () => {
    for (const linkExistingAccountsByEmail of [true, false]) {
      expect(
        decideExternalLogin({
          accountOwnerUserId: undefined,
          emailMatchUserId: undefined,
          emailMatchHasProviderAccount: false,
          linkExistingAccountsByEmail,
        }),
      ).toEqual({ kind: "create" });
    }
  });
});
