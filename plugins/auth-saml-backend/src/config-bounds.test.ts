import { describe, it, expect } from "bun:test";
import { enforceConfigBounds } from "@checkstack/backend-api";
import { isSecretSchema } from "@checkstack/common";
import { z } from "zod";
import { samlConfigV4, samlStrategy } from "./index";
import {
  LINK_INTENT_RELAY_PREFIX,
  linkIntentFromRelayState,
  linkIntentRelayState,
} from "./helpers";

describe("saml config bounds", () => {
  it("accepts the defaults", () => {
    expect(samlConfigV4.safeParse({}).success).toBe(true);
  });
  it("rejects oversized urls and metadata", () => {
    expect(
      samlConfigV4.safeParse({ idpMetadataUrl: `https://${"x".repeat(2100)}.com` }).success,
    ).toBe(false);
    expect(
      samlConfigV4.safeParse({ idpSingleSignOnUrl: `https://${"x".repeat(2100)}.com` }).success,
    ).toBe(false);
    expect(
      samlConfigV4.safeParse({ idpMetadata: "x".repeat(1_048_577) }).success,
    ).toBe(false);
  });
  it("rejects an empty sp entity id", () => {
    expect(samlConfigV4.safeParse({ spEntityId: "" }).success).toBe(false);
  });
  it("keeps the certificate and private key secret after bounding", () => {
    expect(isSecretSchema(samlConfigV4.shape.idpCertificate)).toBe(true);
    expect(isSecretSchema(samlConfigV4.shape.spPrivateKey)).toBe(true);
    expect(
      samlConfigV4.safeParse({ spPrivateKey: "x".repeat(65_537) }).success,
    ).toBe(false);
  });
  it("rejects too many group mappings", () => {
    expect(
      samlConfigV4.safeParse({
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
      enforceConfigBounds({ label: "auth strategy saml", schema: samlConfigV4 }),
    ).not.toThrow();
  });
});

describe("saml config migration to v4", () => {
  it("drops linkExistingAccountsByEmail from stored v3 configs (no email linking)", () => {
    const steps = samlStrategy.config.migrations ?? [];
    const v3ToV4 = steps.find((s) => s.fromVersion === 3 && s.toVersion === 4);
    expect(v3ToV4).toBeDefined();
    const migrated = z.record(z.string(), z.unknown()).parse(
      v3ToV4?.migrate({
        ...samlConfigV4.parse({}),
        linkExistingAccountsByEmail: true,
      }),
    );
    expect("linkExistingAccountsByEmail" in migrated).toBe(false);
    expect(samlConfigV4.safeParse(migrated).success).toBe(true);
    expect(samlStrategy.config.version).toBe(4);
    expect(samlStrategy.supportsLinkIntent).toBe(true);
  });
});

describe("Connect RelayState", () => {
  const token = "abcdefghijklmnopqrstuvwxyz012345_-";

  it("round-trips a link intent through RelayState", () => {
    const relayState = linkIntentRelayState({ linkIntent: token });
    expect(relayState?.startsWith(LINK_INTENT_RELAY_PREFIX)).toBe(true);
    expect(linkIntentFromRelayState({ relayState })).toBe(token);
  });

  it("ignores an ordinary IdP-initiated RelayState (no failed Connect)", () => {
    expect(
      linkIntentFromRelayState({ relayState: "https://checkstack.example/" }),
    ).toBeUndefined();
    expect(linkIntentFromRelayState({ relayState: undefined })).toBeUndefined();
  });

  it("refuses malformed tokens", () => {
    expect(linkIntentRelayState({ linkIntent: "<script>" })).toBeUndefined();
    expect(
      linkIntentFromRelayState({
        relayState: `${LINK_INTENT_RELAY_PREFIX}not a token`,
      }),
    ).toBeUndefined();
  });
});
