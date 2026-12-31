import { describe, expect, it, mock } from "bun:test";
import { X509Certificate } from "node:crypto";
import {
  CERT_EXPIRY_WARNING_DAYS,
  SIGNED_REQUESTS_REQUIRED_MESSAGE,
  describeCertExpiry,
  parseCertificate,
  testSamlConfig,
} from "./test-connection";

/** A self-signed test certificate (CN=idp.test, valid until 2036). */
const CERT_B64 =
  "MIIC5jCCAc6gAwIBAgIULtILoEm9hUiY+xSBHLPFSuPLLh0wDQYJKoZIhvcNAQELBQAwEzERMA8GA1UEAwwIaWRwLnRlc3QwHhcNMjYxMjE2MTcxNDEzWhcNMzYxMjEzMTcxNDEzWjATMREwDwYDVQQDDAhpZHAudGVzdDCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBANC0IlCFQNXT8Fe4BBSBsKY/rQEBqrY5tZGj1dfINcOStW0w7L8uO1DwdMHtn/69trLuDfik7l+JEK3+LP85z9TK2O+MK0W1VFla4+VM7H0HEn5Q5+DY10blUgqn3nFbdlqtjbsGJufH27PSxQz+3cE3fb3EPfSjSPv/7Fr93RK0gNg+9y40AAo7n/WNcT4Y2UdiQjJe8h1Au9/uLvYFAP41FYdwGWORSn1q6z0dvmKHWrsq2XiItV52xKXkB4+ye4FPozLSfM4SbWzoPTAxalxEQOq9PbqO5k8lu1J6goEJjSyk/k8Q+uhRi2nbNbOpSaJ+/9V6P4sv9JnuO1e2gakCAwEAAaMyMDAwHQYDVR0OBBYEFHfuHtmZS0ZhsCSMaZwA3oMTnuwrMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBALM9rGyCKz7w8sU43CK9MXe2oZPAZ3i9sbhhVOUAOtNXPRy60x/gK07OtukXRY2eaCUleisjB66Moz33rxVJIsQS2PIKknx+H7LRF0GC5hyk6RJsF+l1bp04P0YQAOfecWcjVaNzRWytRqzinTdT97v6NzuYxMpGAlLHdrIq1++VQjvoCA8JkSZcqiMeoROSVLatjsza5Go9+ncDezf2u12N2SKcRthFs9WBKd5Z0vBSTJmg4u5PFHhHHIMf1NtmFGbyjx8STzOOPcyGpnpsRh+mk2IKAEiC8VleT5+aE2kme2nPsKJu3v3oy2dK/alaMhqQVmKsMnHDDIElCTteAY4=";
const CERT_PEM = `-----BEGIN CERTIFICATE-----
MIIC5jCCAc6gAwIBAgIULtILoEm9hUiY+xSBHLPFSuPLLh0wDQYJKoZIhvcNAQEL
BQAwEzERMA8GA1UEAwwIaWRwLnRlc3QwHhcNMjYxMjE2MTcxNDEzWhcNMzYxMjEz
MTcxNDEzWjATMREwDwYDVQQDDAhpZHAudGVzdDCCASIwDQYJKoZIhvcNAQEBBQAD
ggEPADCCAQoCggEBANC0IlCFQNXT8Fe4BBSBsKY/rQEBqrY5tZGj1dfINcOStW0w
7L8uO1DwdMHtn/69trLuDfik7l+JEK3+LP85z9TK2O+MK0W1VFla4+VM7H0HEn5Q
5+DY10blUgqn3nFbdlqtjbsGJufH27PSxQz+3cE3fb3EPfSjSPv/7Fr93RK0gNg+
9y40AAo7n/WNcT4Y2UdiQjJe8h1Au9/uLvYFAP41FYdwGWORSn1q6z0dvmKHWrsq
2XiItV52xKXkB4+ye4FPozLSfM4SbWzoPTAxalxEQOq9PbqO5k8lu1J6goEJjSyk
/k8Q+uhRi2nbNbOpSaJ+/9V6P4sv9JnuO1e2gakCAwEAAaMyMDAwHQYDVR0OBBYE
FHfuHtmZS0ZhsCSMaZwA3oMTnuwrMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcN
AQELBQADggEBALM9rGyCKz7w8sU43CK9MXe2oZPAZ3i9sbhhVOUAOtNXPRy60x/g
K07OtukXRY2eaCUleisjB66Moz33rxVJIsQS2PIKknx+H7LRF0GC5hyk6RJsF+l1
bp04P0YQAOfecWcjVaNzRWytRqzinTdT97v6NzuYxMpGAlLHdrIq1++VQjvoCA8J
kSZcqiMeoROSVLatjsza5Go9+ncDezf2u12N2SKcRthFs9WBKd5Z0vBSTJmg4u5P
FHhHHIMf1NtmFGbyjx8STzOOPcyGpnpsRh+mk2IKAEiC8VleT5+aE2kme2nPsKJu
3v3oy2dK/alaMhqQVmKsMnHDDIElCTteAY4=
-----END CERTIFICATE-----`;

const validTo = new Date(new X509Certificate(CERT_PEM).validTo);
const DAY = 24 * 60 * 60 * 1000;
const today = new Date(validTo.getTime() - 400 * DAY);

const metadata = ({
  certificate = CERT_B64,
  wantSigned,
}: { certificate?: string; wantSigned?: boolean } = {}) => `<?xml version="1.0"?>
<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="https://idp.example.com/entity">
  <IDPSSODescriptor${wantSigned === undefined ? "" : ` WantAuthnRequestsSigned="${wantSigned}"`} protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <KeyDescriptor use="signing">
      <KeyInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><X509Data><X509Certificate>${certificate}</X509Certificate></X509Data></KeyInfo>
    </KeyDescriptor>
    <SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="https://idp.example.com/sso"/>
  </IDPSSODescriptor>
</EntityDescriptor>`;

const respond = (body: string, status = 200) =>
  mock(async () => new Response(body, { status }));

describe("describeCertExpiry", () => {
  it("reports the date and the days left", () => {
    const result = describeCertExpiry({ certificate: parseCertificate({ value: CERT_PEM }), now: today });
    expect(result.expired).toBe(false);
    expect(result.soon).toBe(false);
    expect(result.text).toContain(validTo.toISOString().slice(0, 10));
    expect(result.text).toContain("in 400 days");
  });

  it("flags a certificate that expires soon and one that already expired", () => {
    const certificate = parseCertificate({ value: CERT_B64 });
    const soon = describeCertExpiry({
      certificate,
      now: new Date(validTo.getTime() - (CERT_EXPIRY_WARNING_DAYS - 5) * DAY),
    });
    expect(soon).toMatchObject({ expired: false, soon: true });
    const expired = describeCertExpiry({ certificate, now: new Date(validTo.getTime() + 3 * DAY) });
    expect(expired).toMatchObject({ expired: true, soon: false });
    expect(expired.text).toContain("expired on");
  });
});

describe("testSamlConfig signed requests", () => {
  const KEY = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----";

  it("fails when the IdP wants signed requests and signing is off", async () => {
    const result = await testSamlConfig({ config: { idpMetadata: metadata({ wantSigned: true }) }, now: () => today });
    expect(result.ok).toBe(false);
    expect(result.message).toBe(SIGNED_REQUESTS_REQUIRED_MESSAGE);
  });

  it("fails when signing is on but there is no private key", async () => {
    const result = await testSamlConfig({
      config: { idpMetadata: metadata({ wantSigned: true }), signAuthnRequest: true, spPrivateKey: "  " },
      now: () => today,
    });
    expect(result.ok).toBe(false);
    expect(result.message).toBe(SIGNED_REQUESTS_REQUIRED_MESSAGE);
  });

  it("fails when a key is set but signing is off", async () => {
    const result = await testSamlConfig({
      config: { idpMetadata: metadata({ wantSigned: true }), spPrivateKey: KEY },
      now: () => today,
    });
    expect(result.ok).toBe(false);
  });

  it("passes when the IdP wants signed requests and signing plus a key are set", async () => {
    const result = await testSamlConfig({
      config: { idpMetadata: metadata({ wantSigned: true }), signAuthnRequest: true, spPrivateKey: KEY },
      now: () => today,
    });
    expect(result.ok).toBe(true);
  });

  it("does not ask for signing when the IdP does not require it", async () => {
    const result = await testSamlConfig({ config: { idpMetadata: metadata({ wantSigned: false }) }, now: () => today });
    expect(result.ok).toBe(true);
  });
});

describe("testSamlConfig", () => {
  it("fetches the metadata URL fresh and reports the entity ID and certificate expiry", async () => {
    const fetchImpl = respond(metadata());
    const result = await testSamlConfig({
      config: { idpMetadataUrl: "https://idp.example.com/metadata" },
      fetchImpl,
      now: () => today,
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("Entity ID: https://idp.example.com/entity");
    expect(result.message).toContain("expires on");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("parses pasted metadata XML without fetching", async () => {
    const fetchImpl = respond("unused");
    const result = await testSamlConfig({ config: { idpMetadata: metadata() }, fetchImpl, now: () => today });
    expect(result.ok).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("warns when the certificate expires soon but still passes", async () => {
    const result = await testSamlConfig({
      config: { idpMetadata: metadata() },
      now: () => new Date(validTo.getTime() - 10 * DAY),
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("Renew it soon");
  });

  it("fails on an expired certificate", async () => {
    const result = await testSamlConfig({
      config: { idpMetadata: metadata() },
      now: () => new Date(validTo.getTime() + DAY),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("expired on");
  });

  it("fails when the metadata URL answers with an error status", async () => {
    const result = await testSamlConfig({
      config: { idpMetadataUrl: "https://idp.example.com/metadata" },
      fetchImpl: respond("nope", 404),
      now: () => today,
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Could not fetch");
    expect(result.details).toContain("404");
  });

  it("fails when the metadata URL is unreachable", async () => {
    const result = await testSamlConfig({
      config: { idpMetadataUrl: "https://idp.example.com/metadata" },
      fetchImpl: async () => {
        throw new Error("getaddrinfo ENOTFOUND idp.example.com");
      },
    });
    expect(result.ok).toBe(false);
    expect(result.details).toContain("ENOTFOUND");
  });

  it("fails on metadata that is not SAML metadata", async () => {
    const result = await testSamlConfig({ config: { idpMetadata: "<html>login</html>" }, now: () => today });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("not valid SAML");
  });

  it("checks a manual sign-on URL and certificate", async () => {
    const result = await testSamlConfig({
      config: {
        idpSingleSignOnUrl: "https://idp.example.com/sso",
        idpCertificate: CERT_PEM,
        idpEntityId: "https://idp.example.com/entity",
      },
      now: () => today,
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("manual settings");
    expect(result.message).toContain("expires on");
  });

  it("fails on a manual certificate that cannot be read", async () => {
    const result = await testSamlConfig({
      config: { idpSingleSignOnUrl: "https://idp.example.com/sso", idpCertificate: "not a certificate" },
      now: () => today,
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("could not be read");
  });

  it("fails on a manual sign-on URL that is not a URL", async () => {
    const result = await testSamlConfig({
      config: { idpSingleSignOnUrl: "idp", idpCertificate: CERT_PEM },
      now: () => today,
    });
    expect(result.ok).toBe(false);
  });

  it("asks for metadata or manual settings when neither is given", async () => {
    const result = await testSamlConfig({ config: {} });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("metadata");
  });
});
