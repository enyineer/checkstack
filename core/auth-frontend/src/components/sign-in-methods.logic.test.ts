import { describe, expect, it } from "bun:test";
import { BOOTSTRAP_CONNECT_REFUSED_CODE } from "@checkstack/auth-common";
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

  it("recognizes the underscored message a SAML redirect sends", () => {
    const view = describeAuthError({
      error: "An_account_with_this_email_address_already_exists,_so_this_sign-in_is_waiting_for_administrator_approval._To_use_it_right_away,_sign_in_with_your_existing_method_and_connect_it_under_Settings_>_Profile_>_Sign-in_methods.",
    });
    expect(view.suggestConnect).toBe(true);
  });

  it("shows a sentence of a sign-in method, and never a code of the library", () => {
    const shown = (error: string | undefined) => describeAuthError({ error }).message;
    expect(shown("access_denied")).toContain("canceled");
    expect(shown("SAML_authentication_is_not_enabled")).toBe("SAML authentication is not enabled");
    for (const code of [undefined, "state_mismatch", "unable_to_get_user_info", "UNKNOWN", "oauth_provider_not_found"]) {
      expect(shown(code)).toBe("Something went wrong while signing you in. Try again.");
    }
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
