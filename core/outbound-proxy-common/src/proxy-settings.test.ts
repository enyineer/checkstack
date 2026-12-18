import { describe, expect, it } from "bun:test";
import {
  OutboundProxySettingsSchema,
  outboundProxySettings,
} from "./proxy-settings";

describe("outbound proxy settings", () => {
  it("defaults to no proxy, no certificates, no mirrors and fallback on", () => {
    const empty = {
      trustedCertificates: [],
      mirrorRules: [],
      allowDirectFallback: true,
    };
    expect(outboundProxySettings.default).toEqual(empty);
    expect(OutboundProxySettingsSchema.parse({})).toEqual(empty);
  });

  it("migrates a stored version 1 value forward without losing the proxy", async () => {
    const parsed = await outboundProxySettings.config.parse({
      version: 1,
      data: { proxyUrl: "http://proxy:3128", noProxy: "localhost" },
    });
    expect(parsed).toEqual({
      proxyUrl: "http://proxy:3128",
      noProxy: "localhost",
      trustedCertificates: [],
      mirrorRules: [],
      allowDirectFallback: true,
    });
  });

  it("refuses a mirror prefix with a query string or another scheme", () => {
    const rule = {
      id: "r",
      match: "https://a.example/x",
      replaceWith: "https://m.example/y",
    };
    expect(
      OutboundProxySettingsSchema.safeParse({ mirrorRules: [rule] }).success,
    ).toBe(true);
    for (const replaceWith of [
      "https://m.example/y?token=1",
      "ftp://m.example",
      "m.example",
    ]) {
      expect(
        OutboundProxySettingsSchema.safeParse({
          mirrorRules: [{ ...rule, replaceWith }],
        }).success,
      ).toBe(false);
    }
  });

  it("accepts an http(s) proxy URL and rejects another scheme", () => {
    expect(
      OutboundProxySettingsSchema.parse({ proxyUrl: "http://proxy:3128" })
        .proxyUrl,
    ).toBe("http://proxy:3128");
    expect(
      OutboundProxySettingsSchema.safeParse({ proxyUrl: "socks5://proxy:1080" })
        .success,
    ).toBe(false);
  });

  it("marks the proxy URL secret and never returns it", () => {
    // The redacted schema drops the secret field: parsing a value that carries
    // it returns only the non-secret fields.
    const redacted = outboundProxySettings.redactedSchema.parse({
      proxyUrl: "http://user:pass@proxy:3128",
      noProxy: "localhost",
    });
    expect(redacted).toEqual({
      noProxy: "localhost",
      trustedCertificates: [],
      mirrorRules: [],
      allowDirectFallback: true,
    });
  });

  it("keeps the persisted config id and procedure names", () => {
    expect(outboundProxySettings.id).toBe("outbound-proxy");
    expect(outboundProxySettings.names).toEqual({
      get: "getOutboundProxySettings",
      update: "updateOutboundProxySettings",
    });
  });
});
