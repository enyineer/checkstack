import { describe, expect, it } from "bun:test";
import {
  PemCertificateSchema,
  pemProblemMessage,
  splitPemCertificates,
} from "./pem";

const BODY = "MIIBszCCAVmgAwIBAgIUQ0hFQ0tTVEFDS0ZJWFRVUkU=";
const cert = (body = BODY) =>
  `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;

describe("splitPemCertificates", () => {
  it("splits a bundle into normalized single certificates", () => {
    const result = splitPemCertificates({
      text: `Bag Attributes\n${cert()}\r\n\r\n${cert("QUJDRA==")}\n`,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.certificates).toHaveLength(2);
    expect(result.certificates[0]).toBe(`${cert()}\n`);
  });

  it("refuses a private key, even next to a certificate", () => {
    const key =
      "-----BEGIN PRIVATE KEY-----\nQUJDRA==\n-----END PRIVATE KEY-----";
    for (const text of [
      key,
      `${cert()}\n${key}`,
      key.replaceAll("PRIVATE", "RSA PRIVATE"),
    ]) {
      const result = splitPemCertificates({ text });
      expect(result).toEqual({ ok: false, problem: "private-key" });
    }
    expect(pemProblemMessage({ problem: "private-key" })).toContain(
      "PRIVATE KEY",
    );
  });

  it("refuses empty text, text without a certificate, other blocks and bad base64", () => {
    expect(splitPemCertificates({ text: "  " })).toEqual({
      ok: false,
      problem: "empty",
    });
    expect(splitPemCertificates({ text: "hello" })).toEqual({
      ok: false,
      problem: "no-certificate",
    });
    expect(
      splitPemCertificates({
        text: "-----BEGIN CERTIFICATE REQUEST-----\nQUJDRA==\n-----END CERTIFICATE REQUEST-----",
      }),
    ).toEqual({ ok: false, problem: "other-blocks" });
    expect(splitPemCertificates({ text: cert("not base64!!") })).toEqual({
      ok: false,
      problem: "malformed",
    });
  });
});

describe("PemCertificateSchema", () => {
  it("accepts exactly one certificate and says why it refuses the rest", () => {
    expect(PemCertificateSchema.safeParse(cert()).success).toBe(true);
    const two = PemCertificateSchema.safeParse(
      `${cert()}\n${cert("QUJDRA==")}`,
    );
    expect(two.success).toBe(false);
    const key = PemCertificateSchema.safeParse(
      "-----BEGIN PRIVATE KEY-----\nQUJDRA==\n-----END PRIVATE KEY-----",
    );
    expect(key.success).toBe(false);
    if (!key.success)
      expect(key.error.issues[0]?.message).toContain("PRIVATE KEY");
  });
});
