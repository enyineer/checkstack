import { describe, expect, it } from "bun:test";
import {
  buildTargetUri,
  describeConfig,
  resolveSipConfig,
  MAX_CALL_SECONDS,
  sipConfigSchema,
  sipVersionedConfig,
} from "./config";

const BASE = { host: "trunk.example.com", fromNumber: "+4930123456" };

describe("sipConfigSchema", () => {
  it("applies defaults", () => {
    const config = sipConfigSchema.parse(BASE);
    expect(config).toMatchObject({
      port: 5060,
      transport: "udp",
      register: false,
      localSipPort: 0,
      rtpPortMin: 20_000,
      rtpPortMax: 20_099,
      ringTimeoutSeconds: 30,
      preferredCodec: "ulaw",
    });
  });

  it("returns readable errors instead of throwing", () => {
    const result = resolveSipConfig({
      input: { host: "sip://bad host:5060", fromNumber: "" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toStartWith("Invalid SIP configuration:");
      expect(result.message).toContain("without sip: or a port number");
      expect(result.message).toContain("phone number to call from");
      expect(result.message).not.toContain("fromNumber");
    }
    expect(resolveSipConfig({ input: undefined }).ok).toBe(false);
    expect(resolveSipConfig({ input: "x" }).ok).toBe(false);
  });

  it("validates ports and cross-field rules", () => {
    expect(
      resolveSipConfig({
        input: { ...BASE, rtpPortMin: 30_000, rtpPortMax: 20_000 },
      }).ok,
    ).toBe(false);
    expect(resolveSipConfig({ input: { ...BASE, port: 70_000 } }).ok).toBe(
      false,
    );
    expect(resolveSipConfig({ input: { ...BASE, password: "x" } }).ok).toBe(
      false,
    );
    expect(resolveSipConfig({ input: { ...BASE, register: true } }).ok).toBe(
      false,
    );
    expect(
      resolveSipConfig({
        input: { ...BASE, username: "u", password: "p", register: true },
      }).ok,
    ).toBe(true);
  });

  it("never exposes the password in the log description", () => {
    const config = sipConfigSchema.parse({
      ...BASE,
      username: "alice",
      password: "hunter2",
    });
    const text = describeConfig({ config });
    expect(text).toContain("alice");
    expect(text).not.toContain("hunter2");
  });
});

describe("buildTargetUri", () => {
  it("builds a SIP URI for an E.164 number, optionally without the plus", () => {
    const config = sipConfigSchema.parse(BASE);
    expect(buildTargetUri({ to: "+49 151 (123) 456-78", config })).toBe(
      "sip:+4915112345678@trunk.example.com",
    );
    expect(
      buildTargetUri({
        to: "+4915112345678",
        config: { ...config, stripPlus: true },
      }),
    ).toBe("sip:4915112345678@trunk.example.com");
  });

  it("passes SIP URIs through, keeps a custom port and honors the domain", () => {
    const config = sipConfigSchema.parse({ ...BASE, port: 5080 });
    expect(buildTargetUri({ to: "sip:oncall@pbx.example.com", config })).toBe(
      "sip:oncall@pbx.example.com",
    );
    expect(buildTargetUri({ to: "100", config })).toBe(
      "sip:100@trunk.example.com:5080",
    );
    expect(
      buildTargetUri({
        to: "100",
        config: { ...config, domain: "sip.example.com" },
      }),
    ).toBe("sip:100@sip.example.com");
  });
});

describe("maximum call length", () => {
  const stored = {
    host: "sip.example.com",
    fromNumber: "+4930123456",
    ringTimeoutSeconds: 120,
    maxCallSeconds: 3600,
  };

  it("keeps settings saved with a longer call, shortened to what the platform allows", async () => {
    const config = await sipVersionedConfig.parse({ version: 1, data: stored });
    expect(config.maxCallSeconds).toBe(MAX_CALL_SECONDS);
    expect(config.host).toBe("sip.example.com");
  });

  it("rejects a length the platform would cut off", () => {
    expect(sipConfigSchema.safeParse(stored).success).toBe(false);
    expect(
      sipConfigSchema.safeParse({ ...stored, maxCallSeconds: MAX_CALL_SECONDS })
        .success,
    ).toBe(true);
  });
});
