import { describe, expect, it } from "bun:test";
import type { CertificateInfo, OfflineArtifact } from "@checkstack/outbound-proxy-common";
import {
  MIRROR_PRESETS,
  certificatesNeedingAttention,
  offlineFileText,
  offlineGroups,
  offlineGroupSummary,
  platformLabel,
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
      match: "Enter the start of the original address.",
      replaceWith: "Enter the address of your mirror.",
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
    expect(
      validityLabel({ info: info({ notAfter: "2036-12-19T12:00:00.000Z" }) }),
    ).toEqual({ text: "Valid until Dec 19, 2036", tone: "ok" });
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

describe("offline bundle", () => {
  const file = (over: Partial<OfflineArtifact>): OfflineArtifact => ({
    id: "a",
    owner: "voice",
    ownerLabel: "Speech library",
    title: "Speech model",
    group: "Kokoro",
    url: "https://h.example/a.bin",
    effectiveUrl: "https://h.example/a.bin",
    filename: "a.bin",
    sha256: "0".repeat(64),
    size: 1024 * 1024,
    license: "Apache-2.0",
    ...over,
  });

  it("groups files by what they belong to, with count, size and licenses", () => {
    const groups = offlineGroups({
      artifacts: [
        file({}),
        file({ id: "b", title: "Voice Heart" }),
        file({ id: "c", group: undefined, license: "MIT" }),
      ],
    });
    expect(groups.map((g) => g.title)).toEqual(["Kokoro", "Speech library"]);
    expect(offlineGroupSummary({ files: groups[0]!.files })).toBe(
      "2 files, 2 MB, Apache-2.0",
    );
  });

  it("writes the platform in words", () => {
    expect(platformLabel({ platform: "linux-x64" })).toBe("Linux, Intel/AMD");
    expect(platformLabel({ platform: "linux-arm64" })).toBe("Linux, ARM");
    expect(platformLabel({ platform: "freebsd-riscv" })).toBe("freebsd, riscv");
    expect(offlineFileText({ artifact: file({}) })).toBe("1 MB, Apache-2.0");
  });
});
