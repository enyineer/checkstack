import { describe, expect, it } from "bun:test";
import { samlConfigV4, samlStrategy } from "./index";

const configured = (input: Record<string, unknown>) =>
  samlStrategy.isConfigured?.({ config: samlConfigV4.parse(input) });

describe("whether SAML is set up", () => {
  it("needs one complete way to know the identity provider", () => {
    expect(configured({})).toBe(false);
    expect(configured({ idpSingleSignOnUrl: "https://idp.acme.dev/sso" })).toBe(false);
  });

  it("accepts the metadata address, the metadata itself, or address and certificate", () => {
    expect(configured({ idpMetadataUrl: "https://idp.acme.dev/metadata" })).toBe(true);
    expect(configured({ idpMetadata: "<xml/>" })).toBe(true);
    expect(
      configured({ idpSingleSignOnUrl: "https://idp.acme.dev/sso", idpCertificate: "pem" }),
    ).toBe(true);
  });
});
