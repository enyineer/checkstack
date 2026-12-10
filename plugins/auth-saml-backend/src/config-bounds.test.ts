import { describe, it, expect } from "bun:test";
import { enforceConfigBounds, isSecretSchema } from "@checkstack/backend-api";
import { samlConfigV3 } from "./index";

describe("saml config bounds", () => {
  it("accepts the defaults", () => {
    expect(samlConfigV3.safeParse({}).success).toBe(true);
  });
  it("rejects oversized urls and metadata", () => {
    expect(
      samlConfigV3.safeParse({ idpMetadataUrl: `https://${"x".repeat(2100)}.com` }).success,
    ).toBe(false);
    expect(
      samlConfigV3.safeParse({ idpSingleSignOnUrl: `https://${"x".repeat(2100)}.com` }).success,
    ).toBe(false);
    expect(
      samlConfigV3.safeParse({ idpMetadata: "x".repeat(1_048_577) }).success,
    ).toBe(false);
  });
  it("rejects an empty sp entity id", () => {
    expect(samlConfigV3.safeParse({ spEntityId: "" }).success).toBe(false);
  });
  it("keeps the certificate and private key secret after bounding", () => {
    expect(isSecretSchema(samlConfigV3.shape.idpCertificate)).toBe(true);
    expect(isSecretSchema(samlConfigV3.shape.spPrivateKey)).toBe(true);
    expect(
      samlConfigV3.safeParse({ spPrivateKey: "x".repeat(65_537) }).success,
    ).toBe(false);
  });
  it("rejects too many group mappings", () => {
    expect(
      samlConfigV3.safeParse({
        groupMapping: {
          enabled: true,
          groupAttribute: "g",
          mappings: Array.from({ length: 501 }, () => ({ directoryGroup: "g", checkstackRole: "r" })),
        },
      }).success,
    ).toBe(false);
  });

  it("passes the registration-time bounds audit", () => {
    expect(() =>
      enforceConfigBounds({ label: "auth strategy saml", schema: samlConfigV3 }),
    ).not.toThrow();
  });
});
