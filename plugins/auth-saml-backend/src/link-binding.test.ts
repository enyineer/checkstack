import { describe, expect, it } from "bun:test";
import {
  answersAuthnRequest,
  clearSamlLinkBindingCookieHeader,
  readLoginResponseRequestIds,
  readSamlLinkBinding,
  resolveAcsLinkIntent,
  SAML_LINK_BINDING_COOKIE,
  samlLinkBindingCookieHeader,
  withSamlLinkBindingCleared,
} from "./helpers";

const binding = "b".repeat(43);
const requestId = "_7e1c0f3a-2b6d-4c55-9d0e-1f2a3b4c5d6e";
const link = { binding, requestId };

describe("SAML Connect binding cookie", () => {
  it("survives the IdP's cross-site POST but stays out of page scripts", () => {
    const header = samlLinkBindingCookieHeader({ link });
    expect(header).toStartWith(`${SAML_LINK_BINDING_COOKIE}=${binding}.${requestId};`);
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

  it("every ACS response clears it and keeps its own status and cookies", async () => {
    const original = new Response("x", {
      status: 302,
      headers: { location: "/", "set-cookie": "session=1; Path=/" },
    });
    const cleared = withSamlLinkBindingCleared({ response: original });
    expect(cleared.status).toBe(302);
    expect(cleared.headers.get("location")).toBe("/");
    const cookies = cleared.headers.getSetCookie();
    expect(cookies).toContain("session=1; Path=/");
    expect(cookies.some((c) => c.startsWith(`${SAML_LINK_BINDING_COOKIE}=;`) && c.includes("Max-Age=0"))).toBe(true);
    expect(await cleared.text()).toBe("x");
  });

  it("reads only a well-formed binding and request ID of its own name", () => {
    expect(
      readSamlLinkBinding({
        cookieHeader: `other=1; ${SAML_LINK_BINDING_COOKIE}=${binding}.${requestId}`,
      }),
    ).toEqual(link);
    // A binding without the request it was issued for is not accepted.
    expect(
      readSamlLinkBinding({ cookieHeader: `${SAML_LINK_BINDING_COOKIE}=${binding}` }),
    ).toBeUndefined();
    expect(
      readSamlLinkBinding({ cookieHeader: `${SAML_LINK_BINDING_COOKIE}=<x>` }),
    ).toBeUndefined();
    expect(readSamlLinkBinding({ cookieHeader: undefined })).toBeUndefined();
  });
});

const response = ({
  responseInResponseTo,
  assertions,
}: {
  responseInResponseTo?: string;
  assertions: Array<{ inResponseTo?: string }>;
}) =>
  `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r1" Version="2.0"${
    responseInResponseTo ? ` InResponseTo="${responseInResponseTo}"` : ""
  }><saml:Issuer>https://idp.example</saml:Issuer>${assertions
    .map(
      ({ inResponseTo }, index) =>
        `<saml:Assertion ID="_a${index}" Version="2.0"><saml:Subject><saml:NameID>someone</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData Recipient="https://sp.example/acs"${
          inResponseTo ? ` InResponseTo="${inResponseTo}"` : ""
        }/></saml:SubjectConfirmation></saml:Subject></saml:Assertion>`,
    )
    .join("")}</samlp:Response>`;

describe("N6: a Connect accepts only the assertion answering its own AuthnRequest", () => {
  const answers = (samlContent: string) =>
    answersAuthnRequest({ found: readLoginResponseRequestIds({ samlContent }), requestId });

  it("reads the request IDs from the response and its assertion", () => {
    expect(
      readLoginResponseRequestIds({
        samlContent: response({
          responseInResponseTo: requestId,
          assertions: [{ inResponseTo: requestId }],
        }),
      }),
    ).toEqual({
      assertions: 1,
      subjectInResponseTo: [requestId],
      responseInResponseTo: requestId,
    });
  });

  it("accepts the answer to this browser's request", () => {
    expect(answers(response({ responseInResponseTo: requestId, assertions: [{ inResponseTo: requestId }] }))).toBe(true);
    expect(answers(response({ assertions: [{ inResponseTo: requestId }] }))).toBe(true);
  });

  it("refuses an assertion issued for someone else's request", () => {
    expect(answers(response({ responseInResponseTo: "_other", assertions: [{ inResponseTo: "_other" }] }))).toBe(false);
  });

  it("refuses an IdP-initiated assertion (no InResponseTo)", () => {
    expect(answers(response({ assertions: [{}] }))).toBe(false);
  });

  it("refuses a foreign assertion behind a forged Response InResponseTo", () => {
    // The unsigned Response wrapper names the victim's request; the signed
    // assertion inside answers the attacker's own.
    expect(answers(response({ responseInResponseTo: requestId, assertions: [{ inResponseTo: "_attacker" }] }))).toBe(false);
  });

  it("refuses a response with more than one assertion", () => {
    expect(
      answers(response({ assertions: [{ inResponseTo: requestId }, { inResponseTo: "_attacker" }] })),
    ).toBe(false);
    expect(
      answers(response({ assertions: [{ inResponseTo: requestId }, { inResponseTo: requestId }] })),
    ).toBe(false);
  });
});

describe("resolveAcsLinkIntent", () => {
  const always = () => true;
  const never = () => false;

  it("an assertion without a Connect RelayState is an ordinary sign-in", () => {
    expect(
      resolveAcsLinkIntent({ relayStateToken: undefined, link, responseAnswers: never }),
    ).toEqual({ kind: "sign-in" });
  });

  it("H1: a Connect RelayState in a browser without the binding is refused", () => {
    // e.g. the victim opened a forwarded /saml/login?linkIntent= link, or an
    // attacker replayed the RelayState through IdP-initiated SSO.
    expect(
      resolveAcsLinkIntent({
        relayStateToken: "t".repeat(32),
        link: undefined,
        responseAnswers: always,
      }),
    ).toEqual({ kind: "refuse", reason: "browser" });
  });

  it("N6: a foreign assertion auto-posted into the victim's browser (binding present) is refused", () => {
    expect(
      resolveAcsLinkIntent({ relayStateToken: "t".repeat(32), link, responseAnswers: never }),
    ).toEqual({ kind: "refuse", reason: "request" });
  });

  it("asks about this browser's own request ID", () => {
    const asked: string[] = [];
    resolveAcsLinkIntent({
      relayStateToken: "t".repeat(32),
      link,
      responseAnswers: (id) => {
        asked.push(id);
        return true;
      },
    });
    expect(asked).toEqual([requestId]);
  });

  it("a Connect RelayState with the binding and the matching response is a Connect", () => {
    expect(
      resolveAcsLinkIntent({ relayStateToken: "t".repeat(32), link, responseAnswers: always }),
    ).toEqual({ kind: "connect", token: "t".repeat(32), binding });
  });
});
