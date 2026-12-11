import { describe, expect, it } from "bun:test";
import {
  clearSamlLinkBindingCookieHeader,
  readSamlLinkBinding,
  resolveAcsLinkIntent,
  SAML_LINK_BINDING_COOKIE,
  samlLinkBindingCookieHeader,
} from "./helpers";

const binding = "b".repeat(43);

describe("SAML Connect binding cookie", () => {
  it("survives the IdP's cross-site POST but stays out of page scripts", () => {
    const header = samlLinkBindingCookieHeader({ binding });
    expect(header).toStartWith(`${SAML_LINK_BINDING_COOKIE}=${binding};`);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Secure");
    expect(header).toContain("SameSite=None");
    // Scoped to /saml/login and /saml/acs only.
    expect(header).toContain("Path=/api/auth-saml/saml");
    expect(header).toContain("Max-Age=600");
  });

  it("is cleared after use", () => {
    expect(clearSamlLinkBindingCookieHeader()).toContain("Max-Age=0");
  });

  it("reads only a well-formed binding of its own name", () => {
    expect(
      readSamlLinkBinding({
        cookieHeader: `other=1; ${SAML_LINK_BINDING_COOKIE}=${binding}`,
      }),
    ).toBe(binding);
    expect(
      readSamlLinkBinding({ cookieHeader: `${SAML_LINK_BINDING_COOKIE}=<x>` }),
    ).toBeUndefined();
    expect(readSamlLinkBinding({ cookieHeader: undefined })).toBeUndefined();
  });
});

describe("resolveAcsLinkIntent", () => {
  it("an assertion without a Connect RelayState is an ordinary sign-in", () => {
    expect(resolveAcsLinkIntent({ relayStateToken: undefined, binding })).toEqual({
      kind: "sign-in",
    });
  });

  it("H1: a Connect RelayState in a browser without the binding is refused", () => {
    // e.g. the victim opened a forwarded /saml/login?linkIntent= link, or an
    // attacker replayed the RelayState through IdP-initiated SSO.
    expect(
      resolveAcsLinkIntent({ relayStateToken: "t".repeat(32), binding: undefined }),
    ).toEqual({ kind: "refuse" });
  });

  it("a Connect RelayState with the binding is a Connect", () => {
    expect(
      resolveAcsLinkIntent({ relayStateToken: "t".repeat(32), binding }),
    ).toEqual({ kind: "connect", token: "t".repeat(32), binding });
  });
});
