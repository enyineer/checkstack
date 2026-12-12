import { describe, expect, it } from "bun:test";
import {
  OutboundProxySettingsSchema,
  outboundProxySettings,
} from "./proxy-settings";

describe("outbound proxy settings", () => {
  it("defaults to no proxy", () => {
    expect(outboundProxySettings.default).toEqual({});
    expect(OutboundProxySettingsSchema.parse({})).toEqual({});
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
    expect(redacted).toEqual({ noProxy: "localhost" });
  });

  it("keeps the persisted config id and procedure names", () => {
    expect(outboundProxySettings.id).toBe("outbound-proxy");
    expect(outboundProxySettings.names).toEqual({
      get: "getOutboundProxySettings",
      update: "updateOutboundProxySettings",
    });
  });
});
