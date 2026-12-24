import { describe, expect, it } from "bun:test";
import {
  BOOTSTRAP_CONNECT_REFUSED_CODE,
  LINK_REQUEST_PENDING_MESSAGE,
  REGISTRATION_CLOSED_CODE,
  SIGN_IN_MESSAGE_CODE,
} from "@checkstack/auth-common";
import {
  connectRedirectUrl,
  authErrorChrome,
  describeAuthError,
  emailVerificationState,
  planConnect,
  refreshAfterFormConnect,
  verifiableUserIds,
} from "./sign-in-methods.logic";

describe("planConnect", () => {
  it("uses linkSocial for OAuth", () => {
    expect(planConnect({ clientFlow: { type: "oauth" }, supportsConnect: true })).toEqual({ kind: "oauth" });
  });

  it("carries a link intent for redirect and form strategies", () => {
    expect(
      planConnect({
        clientFlow: { type: "redirect", target: "/api/auth-saml/saml/login" },
        supportsConnect: true,
      }),
    ).toEqual({ kind: "redirect", target: "/api/auth-saml/saml/login" });
    const fields = [{ name: "username", label: "Username", type: "text" }];
    expect(
      planConnect({
        clientFlow: { type: "form", target: "/api/auth-ldap/ldap/login", fields },
        supportsConnect: true,
      }),
    ).toEqual({ kind: "form", target: "/api/auth-ldap/ldap/login", fields });
  });

  it("offers nothing for unsupported strategies, custom flows or the password (no client flow)", () => {
    expect(planConnect({ clientFlow: { type: "oauth" }, supportsConnect: false })).toEqual({ kind: "unsupported" });
    expect(planConnect({ clientFlow: undefined, supportsConnect: false })).toEqual({ kind: "unsupported" });
    expect(
      planConnect({ clientFlow: { type: "custom", slot: "acme.passkey" }, supportsConnect: true }),
    ).toEqual({ kind: "unsupported" });
  });
});

describe("connectRedirectUrl", () => {
  it("appends the link intent and keeps same-origin targets relative", () => {
    expect(
      connectRedirectUrl({
        target: "/api/auth-saml/saml/login",
        token: "tok_123",
        origin: "https://cs.example",
      }),
    ).toBe("/api/auth-saml/saml/login?linkIntent=tok_123");
  });

  it("keeps existing query parameters and absolute cross-origin targets", () => {
    expect(
      connectRedirectUrl({
        target: "https://api.example/saml/login?x=1",
        token: "t",
        origin: "https://cs.example",
      }),
    ).toBe("https://api.example/saml/login?x=1&linkIntent=t");
  });
});

describe("emailVerificationState", () => {
  it("never calls a placeholder verified", () => {
    expect(emailVerificationState({ emailVerified: true, emailIsPlaceholder: true })).toBe("placeholder");
    expect(emailVerificationState({ emailVerified: true, emailIsPlaceholder: false })).toBe("verified");
    expect(emailVerificationState({ emailVerified: false, emailIsPlaceholder: false })).toBe("unverified");
  });
});

describe("describeAuthError", () => {
  it("explains a pending link request and suggests Connect", () => {
    const view = describeAuthError({ error: "link_request_pending" });
    expect(view.title).toBe("Waiting for approval");
    expect(view.suggestConnect).toBe(true);
  });

  it("explains better-auth's account_not_linked refusal", () => {
    expect(describeAuthError({ error: "account_not_linked" }).suggestConnect).toBe(true);
  });

  it("explains a Connect refused for an account on its administrator-set password", () => {
    const view = describeAuthError({ error: BOOTSTRAP_CONNECT_REFUSED_CODE });
    expect(view.title).toBe("Connect not allowed yet");
    expect(view.message).toContain("administrator set this account's password");
    // The advice is "sign in from the sign-in page", not "connect from
    // settings" (which would loop straight back to the same refusal).
    expect(view.suggestConnect).toBe(false);
    expect(view.linkPending).toBe(false);
  });

  it("recognizes the message SAML and LDAP send for a pending request", () => {
    const view = describeAuthError({
      error: SIGN_IN_MESSAGE_CODE,
      message: LINK_REQUEST_PENDING_MESSAGE,
    });
    expect(view.linkPending).toBe(true);
  });

  it("explains the codes of a canceled sign-in and of closed registration", () => {
    const shown = (error: string) => describeAuthError({ error }).message;
    expect(shown("access_denied")).toContain("canceled");
    expect(shown("USER_DENIED")).toContain("canceled");
    expect(shown(REGISTRATION_CLOSED_CODE)).toContain("Only an administrator can create accounts");
  });

  it("never shows the words of the address (LATE-41)", () => {
    const general = "Something went wrong while signing you in. Try again.";
    for (const error of [
      undefined,
      "state_mismatch",
      SIGN_IN_MESSAGE_CODE,
      "Your_account_is_locked._Call_+1_555_0100.",
      "Your account is locked. Call +1 555 0100.",
      "Registration is currently disabled. Call +1 555 0100.",
    ]) {
      expect(describeAuthError({ error }).message).toBe(general);
    }
  });

  it("shows the message of a method only for the redirect that brought it", () => {
    const message = "SAML authentication is not enabled";
    const shown = (error: string) => describeAuthError({ error, message }).message;
    expect(shown(SIGN_IN_MESSAGE_CODE)).toBe(message);
    expect(shown("access_denied")).toContain("canceled");
    expect(shown("state_mismatch")).not.toBe(message);
  });
});

describe("refreshAfterFormConnect", () => {
  it("invalidates every auth query, so the profile's email badge refreshes too", async () => {
    const plugins: string[] = [];
    await refreshAfterFormConnect({
      refreshPlugin: async ({ pluginId }) => {
        plugins.push(pluginId);
      },
    });
    // The whole plugin, not one procedure: a connect changes the method
    // list AND (by verifying the email) getCurrentUserProfile.
    expect(plugins).toEqual(["auth"]);
  });
});

describe("authErrorChrome", () => {
  it("frames a pending link request as waiting, not as an error", () => {
    const chrome = authErrorChrome({
      view: describeAuthError({ error: "link_request_pending" }),
    });
    expect(chrome.alertTone).toBe("info");
    expect(chrome.heading).not.toContain("error");
  });

  it("keeps real failures as errors", () => {
    const chrome = authErrorChrome({
      view: describeAuthError({ error: "access_denied" }),
    });
    expect(chrome.alertTone).toBe("danger");
    expect(chrome.heading).toBe("Sign-in failed");
  });
});

describe("verifiableUserIds", () => {
  it("keeps only selected, unverified, real addresses", () => {
    const users = [
      { id: "a", email: "a@example.com", emailVerified: false },
      { id: "b", email: "b@example.com", emailVerified: true },
      { id: "c", email: "carol@ldap.local", emailVerified: false },
      { id: "d", email: "d@example.com", emailVerified: false },
    ];
    expect(
      verifiableUserIds({ users, selectedIds: new Set(["a", "b", "c"]) }),
    ).toEqual(["a"]);
  });
});
