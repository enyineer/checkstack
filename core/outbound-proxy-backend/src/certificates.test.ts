import { describe, expect, it } from "bun:test";
import { selfSignedTls } from "@checkstack/test-utils-backend";
import { describePem, inspectPemText } from "./certificates";

describe("inspectPemText", () => {
  it("describes subject, issuer, fingerprint and validity of a certificate", () => {
    const tlsMaterial = selfSignedTls({
      commonName: "Corp Root CA",
      validDays: 400,
    });
    const result = inspectPemText({ text: tlsMaterial.cert });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [only] = result.certificates;
    expect(only?.info.subject).toContain("Corp Root CA");
    expect(only?.info.fingerprint256).toBe(tlsMaterial.fingerprint256);
    expect(only?.info.validity).toBe("valid");
    expect(only?.info.selfSigned).toBe(true);
  });

  it("flags expired and soon-expiring certificates", () => {
    const now = new Date();
    const day = 86_400_000;
    const expired = selfSignedTls({
      notBefore: new Date(now.getTime() - 400 * day),
      notAfter: new Date(now.getTime() - 5 * day),
    });
    const soon = selfSignedTls({
      notBefore: new Date(now.getTime() - 10 * day),
      notAfter: new Date(now.getTime() + 10 * day),
    });
    expect(describePem({ pem: expired.cert }).validity).toBe("expired");
    expect(describePem({ pem: expired.cert }).daysRemaining).toBeLessThan(0);
    expect(describePem({ pem: soon.cert }).validity).toBe("expiring-soon");
  });

  it("splits a bundle into one entry per certificate", () => {
    const a = selfSignedTls({ commonName: "A" });
    const b = selfSignedTls({ commonName: "B" });
    const result = inspectPemText({ text: `${a.cert}\n${b.cert}` });
    expect(result.ok && result.certificates.length).toBe(2);
  });

  it("refuses a private key with a clear message and returns nothing to store", () => {
    const material = selfSignedTls();
    const result = inspectPemText({
      text: `${material.cert}\n${material.key}`,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("PRIVATE KEY");
  });

  it("refuses text that looks like a certificate but is not X.509", () => {
    const result = inspectPemText({
      text: "-----BEGIN CERTIFICATE-----\nQUJDRA==\n-----END CERTIFICATE-----",
    });
    expect(result.ok).toBe(false);
  });
});
