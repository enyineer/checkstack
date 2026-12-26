import { describe, expect, it, spyOn } from "bun:test";
import * as samlify from "samlify";
import "./index";

const NS =
  'xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" xmlns:ds="http://www.w3.org/2000/09/xmldsig#"';

const SIGNATURE = `<ds:Signature><ds:SignedInfo><ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/><ds:Reference URI="#a1"><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/></ds:Transforms><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/><ds:DigestValue>AAAA</ds:DigestValue></ds:Reference></ds:SignedInfo><ds:SignatureValue>AAAA</ds:SignatureValue></ds:Signature>`;

function assertion({ extra = "", signature = SIGNATURE }: { extra?: string; signature?: string } = {}): string {
  return `<saml:Assertion ID="a1" Version="2.0" IssueInstant="2026-01-01T00:00:00Z"><saml:Issuer>https://idp.example/realm</saml:Issuer>${signature}<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">alice@example.test</saml:NameID></saml:Subject><saml:Conditions NotBefore="2026-01-01T00:00:00Z" NotOnOrAfter="2026-01-01T00:05:00Z"><saml:AudienceRestriction><saml:Audience>sp</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="2026-01-01T00:00:00Z"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:unspecified</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement><saml:Attribute Name="email"><saml:AttributeValue>alice@example.test</saml:AttributeValue></saml:Attribute></saml:AttributeStatement>${extra}</saml:Assertion>`;
}

function response({ body }: { body: string }): string {
  return `<samlp:Response ${NS} ID="r1" Version="2.0" IssueInstant="2026-01-01T00:00:00Z" Destination="https://sp.example/acs"><saml:Issuer>https://idp.example/realm</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>${body}</samlp:Response>`;
}

async function validate(xml: string): Promise<"valid" | "rejected"> {
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    await samlify.SamlLib.isValidXml(xml);
    return "valid";
  } catch {
    return "rejected";
  } finally {
    error.mockRestore();
  }
}

describe("SAML schema validator", () => {
  it("accepts a well-formed Keycloak-shaped response (signed assertion in a success response)", async () => {
    expect(await validate(response({ body: assertion() }))).toBe("valid");
  });

  it("rejects an assertion carrying a duplicated Signature (signature wrapping shape)", async () => {
    expect(await validate(response({ body: assertion({ signature: SIGNATURE + SIGNATURE }) }))).toBe("rejected");
  });

  it("rejects an assertion with an element the schema does not allow", async () => {
    expect(await validate(response({ body: assertion({ extra: "<saml:Injected>bob@example.test</saml:Injected>" }) }))).toBe(
      "rejected",
    );
  });

  it("rejects an Assertion nested inside an arbitrary wrapper element", async () => {
    expect(await validate(response({ body: `<Wrapper>${assertion()}</Wrapper>` }))).toBe("rejected");
  });

  it("rejects a document that is not XML", async () => {
    expect(await validate("not xml at all")).toBe("rejected");
  });
});
