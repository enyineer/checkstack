import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import tls from "node:tls";
import { afterEach, describe, expect, it } from "bun:test";

import { resolveS3Ca } from "./s3-client";
import { s3ConfigSchema } from "./config";

const EXTRA = "-----BEGIN CERTIFICATE-----\nEXTRA\n-----END CERTIFICATE-----";
const OWN = "-----BEGIN CERTIFICATE-----\nOWN\n-----END CERTIFICATE-----";

afterEach(() => setOutboundTrustProvider(undefined));

describe("S3 trust of Checkstack's certificates", () => {
  it("includes the trusted certificates when the option is on", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    const ca = await resolveS3Ca({ trust: true, caCertificate: undefined });
    expect(ca).toContain(EXTRA);
    expect(ca?.length).toBe(tls.rootCertificates.length + 1);
  });

  it("excludes them when the option is off", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    expect(
      await resolveS3Ca({ trust: false, caCertificate: undefined }),
    ).toBeUndefined();
    const withOwn = await resolveS3Ca({ trust: false, caCertificate: OWN });
    expect(withOwn).toContain(OWN);
    expect(withOwn).not.toContain(EXTRA);
  });

  it("merges the adapter's own certificate with the trusted ones, keeping the system roots", async () => {
    setOutboundTrustProvider(async () => [EXTRA]);
    const ca = await resolveS3Ca({ trust: true, caCertificate: OWN });
    expect(ca).toContain(EXTRA);
    expect(ca).toContain(OWN);
    expect(ca?.length).toBe(tls.rootCertificates.length + 2);
  });

  it("falls back to the default trust when the provider fails, and reads it on every call", async () => {
    setOutboundTrustProvider(async () => {
      throw new Error("settings unreachable");
    });
    expect(
      await resolveS3Ca({ trust: true, caCertificate: undefined }),
    ).toBeUndefined();
    setOutboundTrustProvider(async () => [EXTRA]);
    expect(
      await resolveS3Ca({ trust: true, caCertificate: undefined }),
    ).toContain(EXTRA);
  });

  it("defaults the option to on and keeps an explicit off", () => {
    const base = {
      bucket: "my-bucket",
      accessKeyId: "a",
      secretAccessKey: "b",
    };
    expect(s3ConfigSchema.parse(base).trustCheckstackCertificates).toBe(true);
    expect(
      s3ConfigSchema.parse({ ...base, trustCheckstackCertificates: false })
        .trustCheckstackCertificates,
    ).toBe(false);
  });
});
