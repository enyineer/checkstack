import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { afterEach, describe, expect, it } from "bun:test";
import tls from "node:tls";

import { buildLdapTlsOptions } from "./ldap-tls";
import { ldapStrategy } from "./index";

const EXTRA = "-----BEGIN CERTIFICATE-----\nextra\n-----END CERTIFICATE-----";

describe("buildLdapTlsOptions", () => {
  afterEach(() => setOutboundTrustProvider(undefined));
  const url = "ldaps://ldap.example.com:636";

  it("on: includes the extra CA and the system roots", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    const options = await buildLdapTlsOptions({
      url,
      tlsOptions: {
        rejectUnauthorized: true,
        trustCheckstackCertificates: true,
      },
    });
    expect(options?.ca).toEqual([...tls.rootCertificates, EXTRA]);
  });

  it("on by default when the field is absent, merged with a custom CA", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    const options = await buildLdapTlsOptions({
      url,
      tlsOptions: { rejectUnauthorized: true, ca: "CUSTOM" },
    });
    expect(options?.ca).toEqual([...tls.rootCertificates, EXTRA, "CUSTOM"]);
  });

  it("off: does not include the extra CA", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    const options = await buildLdapTlsOptions({
      url,
      tlsOptions: {
        rejectUnauthorized: true,
        trustCheckstackCertificates: false,
        ca: "CUSTOM",
      },
    });
    expect(options).toEqual({ rejectUnauthorized: true, ca: "CUSTOM" });
  });

  it("falls back to the previous behavior when the provider fails", async () => {
    setOutboundTrustProvider(async () => {
      throw new Error("boom");
    });
    const options = await buildLdapTlsOptions({
      url,
      tlsOptions: { rejectUnauthorized: true },
    });
    expect(options).toEqual({ rejectUnauthorized: true });
  });

  it("returns nothing for a plain ldap:// URL", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    expect(
      await buildLdapTlsOptions({
        url: "ldap://ldap.example.com",
        tlsOptions: { rejectUnauthorized: true },
      }),
    ).toBeUndefined();
  });
});

describe("LDAP config migration to v6", () => {
  const migrations = { steps: ldapStrategy.config.migrations };
  it("sets trustCheckstackCertificates true on existing tlsOptions", async () => {
    expect(ldapStrategy.config.version).toBe(6);
    const step = migrations.steps.find(
      (candidate) => candidate.fromVersion === 5,
    );
    expect(step).toBeDefined();
    const migrated = await step!.migrate({
      tlsOptions: { rejectUnauthorized: false, ca: "X" },
    });
    expect(migrated).toEqual({
      tlsOptions: {
        rejectUnauthorized: false,
        ca: "X",
        trustCheckstackCertificates: true,
      },
    });
    const kept = await step!.migrate({
      tlsOptions: {
        rejectUnauthorized: true,
        trustCheckstackCertificates: false,
      },
    });
    expect(kept).toMatchObject({
      tlsOptions: { trustCheckstackCertificates: false },
    });
  });
});
