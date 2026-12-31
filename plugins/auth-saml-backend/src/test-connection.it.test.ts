import { generateKeyPairSync } from "node:crypto";
import { beforeAll, expect, it } from "bun:test";
import { resolveText } from "@checkstack/common";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { SIGNED_REQUESTS_REQUIRED_MESSAGE, testSamlConfig } from "./test-connection";

const keycloak = itServices.keycloak;
const realmEntityId = `${keycloak.url}/realms/${keycloak.realm}`;

// Keycloak's default descriptor sets WantAuthnRequestsSigned="true", so a config
// that passes the test must sign its requests.
const signing = {
  signAuthnRequest: true,
  spPrivateKey: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
    type: "pkcs8",
    format: "pem",
  }) as string,
};

describeItService("keycloak", "testSamlConfig against Keycloak", () => {
  let metadataXml = "";

  beforeAll(async () => {
    const response = await fetch(keycloak.samlDescriptorUrl);
    expect(response.status).toBe(200);
    metadataXml = await response.text();
  });

  it("reads the live descriptor URL: ok, the realm's entity id and the signing certificate expiry", async () => {
    const result = await testSamlConfig({ config: { idpMetadataUrl: keycloak.samlDescriptorUrl, ...signing } });
    expect(result.ok).toBe(true);
    expect(result.message).toContain(`Entity ID: ${realmEntityId}.`);
    expect(result.message).toMatch(/signing certificate expires on \d{4}-\d{2}-\d{2} \(in \d+ days?\)/);
    expect(result.details).toContain(`Entity ID: ${realmEntityId}`);
    expect(result.details).toContain(`metadata from ${keycloak.samlDescriptorUrl}`);
  });

  it("the live descriptor requires signed requests: fails with a plain message while signing is off or the key is missing", async () => {
    const off = await testSamlConfig({ config: { idpMetadataUrl: keycloak.samlDescriptorUrl } });
    expect(off.ok).toBe(false);
    expect(off.message).toBe(SIGNED_REQUESTS_REQUIRED_MESSAGE);
    expect(off.message).toContain("Turn on Sign requests");

    const noKey = await testSamlConfig({
      config: { idpMetadataUrl: keycloak.samlDescriptorUrl, signAuthnRequest: true },
    });
    expect(noKey.ok).toBe(false);
    expect(noKey.message).toBe(SIGNED_REQUESTS_REQUIRED_MESSAGE);

    const keyButOff = await testSamlConfig({
      config: { idpMetadataUrl: keycloak.samlDescriptorUrl, spPrivateKey: signing.spPrivateKey },
    });
    expect(keyButOff.ok).toBe(false);
  });

  it("accepts pasted metadata XML fetched from the same descriptor", async () => {
    const result = await testSamlConfig({ config: { idpMetadata: metadataXml, ...signing } });
    expect(result.ok).toBe(true);
    expect(result.message).toContain(`Entity ID: ${realmEntityId}.`);
    expect(result.details).toContain("metadata you pasted");
  });

  it("prefers pasted XML over the URL", async () => {
    const result = await testSamlConfig({
      config: { idpMetadata: metadataXml, idpMetadataUrl: "http://127.0.0.1:1/never-fetched", ...signing },
    });
    expect(result.ok).toBe(true);
  });

  it("flags the realm's certificate as expired when judged in the far future", async () => {
    const result = await testSamlConfig({
      config: { idpMetadata: metadataXml, ...signing },
      now: () => new Date("2999-01-01T00:00:00Z"),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("signing certificate expired on");
  });

  it("warns to renew when the certificate expires within 30 days", async () => {
    const first = await testSamlConfig({ config: { idpMetadata: metadataXml, ...signing } });
    const expiry = /expires on (\d{4}-\d{2}-\d{2})/.exec(resolveText(first.message))?.[1];
    expect(expiry).toBeDefined();
    const nearly = new Date(new Date(`${expiry}T00:00:00Z`).getTime() - 5 * 24 * 60 * 60 * 1000);
    const result = await testSamlConfig({ config: { idpMetadata: metadataXml, ...signing }, now: () => nearly });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("Renew it soon");
  });

  it("fails for a metadata URL that Keycloak answers with 404 (unknown realm)", async () => {
    const result = await testSamlConfig({
      config: { idpMetadataUrl: `${keycloak.url}/realms/no-such-realm/protocol/saml/descriptor` },
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Could not fetch the identity provider metadata");
    expect(result.details).toBeTruthy();
  });

  it("fails for a metadata URL nobody listens on", async () => {
    const port = await freePort();
    const result = await testSamlConfig({
      config: { idpMetadataUrl: `http://127.0.0.1:${port}/descriptor` },
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Could not fetch the identity provider metadata");
  });

  it("fails when the fetched document is not SAML metadata", async () => {
    const result = await testSamlConfig({ config: { idpMetadata: "<html>not metadata</html>" } });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("not valid SAML identity provider metadata");
  });

  it("accepts the manual settings built from the real metadata (SSO URL + signing certificate)", async () => {
    const certificate = /<(?:\w+:)?X509Certificate>([^<]+)<\//.exec(metadataXml)?.[1];
    expect(certificate).toBeDefined();
    const result = await testSamlConfig({
      config: {
        idpEntityId: realmEntityId,
        idpSingleSignOnUrl: `${realmEntityId}/protocol/saml`,
        idpCertificate: certificate,
      },
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("Using the manual settings");
    expect(result.message).toContain("signing certificate expires on");
  });
});
