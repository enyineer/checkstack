import { describe, expect, it } from "bun:test";
import type { CertificateInfo } from "@checkstack/outbound-proxy-common";
import {
  MIRROR_PRESETS,
  certificatesNeedingAttention,
  formatFileSize,
  mirrorRuleIssues,
  newMirrorRule,
  sameRules,
  shadowedRuleIds,
  suggestedCertificateName,
  validityLabel,
} from "./outbound-network.logic";

const info = (over: Partial<CertificateInfo>): CertificateInfo => ({
  subject: "CN=Corp Root CA, O=Corp",
  issuer: "CN=Corp Root CA, O=Corp",
  fingerprint256: "AA:BB",
  serialNumber: "01",
  notBefore: "2025-01-01T00:00:00.000Z",
  notAfter: "2030-01-01T00:00:00.000Z",
  validity: "valid",
  daysRemaining: 1000,
  isCa: true,
  selfSigned: true,
  ...over,
});

describe("mirror presets", () => {
  it("every preset is a valid, saveable rule", () => {
    for (const preset of MIRROR_PRESETS) {
      expect(mirrorRuleIssues({ rule: newMirrorRule({ preset }) })).toEqual({});
    }
  });
});

describe("mirrorRuleIssues", () => {
  it("asks for both prefixes and refuses a query string", () => {
    const blank = newMirrorRule();
    expect(mirrorRuleIssues({ rule: blank })).toEqual({
      match: "Enter the URL prefix to match.",
      replaceWith: "Enter the mirror URL prefix.",
    });
    expect(
      mirrorRuleIssues({
        rule: {
          ...blank,
          match: "https://a.example",
          replaceWith: "https://m.example?x=1",
        },
      }).replaceWith,
    ).toContain("query");
  });
});

describe("shadowedRuleIds", () => {
  const rule = (id: string, match: string, enabled = true) => ({
    ...newMirrorRule(),
    id,
    match,
    replaceWith: "https://m.example",
    enabled,
  });

  it("flags a rule an earlier enabled rule already covers", () => {
    const rules = [
      rule("a", "https://github.com"),
      rule("b", "https://github.com/org/repo"),
      rule("c", "https://huggingface.co"),
    ];
    expect([...shadowedRuleIds({ rules })]).toEqual(["b"]);
  });

  it("ignores disabled earlier rules and a more specific rule placed first", () => {
    expect(
      shadowedRuleIds({
        rules: [
          rule("a", "https://github.com", false),
          rule("b", "https://github.com/org"),
        ],
      }).size,
    ).toBe(0);
    expect(
      shadowedRuleIds({
        rules: [
          rule("a", "https://github.com/org"),
          rule("b", "https://github.com"),
        ],
      }).size,
    ).toBe(0);
  });
});

describe("sameRules", () => {
  it("compares order and content", () => {
    const a = { ...newMirrorRule(), id: "a" };
    const b = { ...newMirrorRule(), id: "b" };
    expect(sameRules({ a: [a, b], b: [a, b] })).toBe(true);
    expect(sameRules({ a: [a, b], b: [b, a] })).toBe(false);
  });
});

describe("certificate presentation", () => {
  it("words expired, expiring and valid certificates", () => {
    expect(
      validityLabel({ info: info({ validity: "expired", daysRemaining: -3 }) }),
    ).toEqual({
      text: "Expired 3 days ago",
      tone: "error",
    });
    expect(
      validityLabel({
        info: info({ validity: "expiring-soon", daysRemaining: 12 }),
      }),
    ).toEqual({
      text: "Expires in 12 days",
      tone: "warning",
    });
    expect(validityLabel({ info: info({}) }).tone).toBe("ok");
  });

  it("counts what needs attention", () => {
    expect(
      certificatesNeedingAttention({
        infos: [
          info({}),
          info({ validity: "expired" }),
          info({ validity: "expiring-soon" }),
          info({ validity: "expiring-soon" }),
          undefined,
        ],
      }),
    ).toEqual({ expired: 1, expiringSoon: 2 });
  });

  it("suggests the common name as the label", () => {
    expect(
      suggestedCertificateName({ subject: "O=Corp, CN=Corp Root CA, C=DE" }),
    ).toBe("Corp Root CA");
    expect(suggestedCertificateName({ subject: "O=Corp" })).toBe("O=Corp");
  });
});

describe("formatFileSize", () => {
  it("never shows a small file as 0 MB", () => {
    expect(formatFileSize({ bytes: 412 * 1024 })).toBe("412 KB");
    expect(formatFileSize({ bytes: 300 })).toBe("300 B");
    expect(formatFileSize({ bytes: 18.2 * 1024 * 1024 })).toBe("18.2 MB");
  });
});
