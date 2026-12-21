import { encrypt, setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { afterEach, describe, expect, it } from "bun:test";
import tls from "node:tls";

import { buildSmtpTransportOptions, smtpStrategy } from "./index";

const EXTRA = "-----BEGIN CERTIFICATE-----\nextra\n-----END CERTIFICATE-----";
const base = {
  host: "smtp.example.com",
  port: 465,
  secure: true,
  fromAddress: "ops@example.com",
};

describe("SMTP Trust Checkstack's certificates", () => {
  afterEach(() => setOutboundTrustProvider(undefined));

  it("on: tls.ca has the extra CA and the system roots", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    const options = await buildSmtpTransportOptions({
      config: { ...base, trustCheckstackCertificates: true },
    });
    expect(options.tls?.ca).toEqual([...tls.rootCertificates, EXTRA]);
  });

  it("off: no tls.ca", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    const options = await buildSmtpTransportOptions({
      config: { ...base, trustCheckstackCertificates: false },
    });
    expect(options.tls).toBeUndefined();
  });

  it("falls back to default trust when the provider fails", async () => {
    setOutboundTrustProvider(async () => {
      throw new Error("boom");
    });
    const options = await buildSmtpTransportOptions({
      config: { ...base, trustCheckstackCertificates: true },
    });
    expect(options.tls).toBeUndefined();
  });

  it("migrates v1 configs to trust, keeping an explicit choice", async () => {
    expect(smtpStrategy.config.version).toBe(3);
    const migrated = await smtpStrategy.config.migrateRecord({
      version: 1,
      data: { host: "h", port: 587, secure: false },
    });
    expect(migrated.version).toBe(3);
    expect(migrated.data).toMatchObject({ trustCheckstackCertificates: true });
    const kept = await smtpStrategy.config.migrateRecord({
      version: 1,
      data: { trustCheckstackCertificates: false },
    });
    expect(kept.data).toMatchObject({ trustCheckstackCertificates: false });
  });

  it("v3 migration decrypts the stored username so it is a readable field, and is idempotent", async () => {
    process.env.ENCRYPTION_MASTER_KEY ??= "a".repeat(64);
    const migrated = await smtpStrategy.config.migrateRecord({
      version: 2,
      data: {
        host: "h",
        port: 587,
        secure: false,
        trustCheckstackCertificates: true,
        username: encrypt("mailer@acme.example"),
        password: encrypt("hunter2"),
      },
    });
    expect(migrated.version).toBe(3);
    const data = migrated.data as Record<string, unknown>;
    expect(data.username).toBe("mailer@acme.example");
    // The password stays secret: still ciphertext until the config service decrypts it.
    expect(data.password).not.toBe("hunter2");
    const again = await smtpStrategy.config.migrateRecord({
      version: 2,
      data: { username: "already-plain", trustCheckstackCertificates: true },
    });
    expect((again.data as Record<string, unknown>).username).toBe("already-plain");
  });
});
