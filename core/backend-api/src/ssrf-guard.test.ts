import { describe, it, expect } from "bun:test";
import {
  parseCidr,
  ipInCidr,
  findBlockingCidr,
  resolveAndValidateHost,
  pinUrlToIp,
  SsrfBlockedError,
  DEFAULT_EGRESS_DENY_CIDRS,
} from "./ssrf-guard";

describe("CIDR matching", () => {
  it("matches IPv4 addresses inside a range", () => {
    const cidr = parseCidr("169.254.0.0/16")!;
    expect(cidr).not.toBeNull();
    expect(ipInCidr("169.254.169.254", cidr)).toBe(true);
    expect(ipInCidr("169.254.0.1", cidr)).toBe(true);
    expect(ipInCidr("10.0.0.1", cidr)).toBe(false);
    expect(ipInCidr("8.8.8.8", cidr)).toBe(false);
  });

  it("matches IPv6 addresses inside a range", () => {
    const fc00 = parseCidr("fc00::/7")!;
    // fd00:ec2::254 (IPv6 IMDS alias) falls inside fc00::/7.
    expect(ipInCidr("fd00:ec2::254", fc00)).toBe(true);
    expect(ipInCidr("2001:4860:4860::8888", fc00)).toBe(false);

    const fe80 = parseCidr("fe80::/10")!;
    expect(ipInCidr("fe80::1", fe80)).toBe(true);
    expect(ipInCidr("2001:db8::1", fe80)).toBe(false);
  });

  it("does not cross IP versions", () => {
    const v4 = parseCidr("0.0.0.0/0")!;
    expect(ipInCidr("::1", v4)).toBe(false);
  });

  it("rejects malformed CIDRs", () => {
    expect(parseCidr("not-a-cidr")).toBeNull();
    expect(parseCidr("10.0.0.0/99")).toBeNull();
    expect(parseCidr("999.0.0.0/8")).toBeNull();
  });

  it("findBlockingCidr returns the first matching denied range", () => {
    expect(
      findBlockingCidr({
        ip: "169.254.169.254",
        denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
      }),
    ).toBe("169.254.0.0/16");
    expect(
      findBlockingCidr({ ip: "8.8.8.8", denyCidrs: DEFAULT_EGRESS_DENY_CIDRS }),
    ).toBeNull();
    // RFC1918 is NOT in the default denylist (internal probing stays allowed).
    expect(
      findBlockingCidr({
        ip: "10.1.2.3",
        denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
      }),
    ).toBeNull();
    expect(
      findBlockingCidr({
        ip: "192.168.1.1",
        denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
      }),
    ).toBeNull();
  });
});

describe("IPv6 addresses embedding a denied IPv4", () => {
  const v4Deny = ["169.254.0.0/16", "127.0.0.0/8", "10.0.0.0/8"];

  // Each of these spells a denied IPv4 target in an IPv6 form; all of them
  // used to slip past the v4 deny ranges because a v6 address never matched a
  // v4 CIDR.
  const smuggled: Array<[string, string]> = [
    ["::ffff:169.254.169.254", "169.254.0.0/16"], // mapped, dotted tail
    ["::ffff:a9fe:a9fe", "169.254.0.0/16"], // mapped, hex (WHATWG-normalized)
    ["::ffff:7f00:1", "127.0.0.0/8"], // mapped loopback
    ["0:0:0:0:0:ffff:7f00:1", "127.0.0.0/8"], // mapped, uncompressed
    ["::ffff:0:a9fe:a9fe", "169.254.0.0/16"], // SIIT translated
    ["::7f00:1", "127.0.0.0/8"], // IPv4-compatible (deprecated)
    ["::169.254.169.254", "169.254.0.0/16"], // IPv4-compatible, dotted
    ["64:ff9b::a9fe:a9fe", "169.254.0.0/16"], // NAT64 well-known prefix
    ["64:ff9b::169.254.169.254", "169.254.0.0/16"], // NAT64, dotted
    ["64:ff9b:1::a9fe:a9fe", "169.254.0.0/16"], // NAT64 local-use prefix
    ["2002:a9fe:a9fe::", "169.254.0.0/16"], // 6to4
    ["2002:a00:1::1", "10.0.0.0/8"], // 6to4 to RFC1918
    // Teredo: client 169.254.169.254 obfuscated (xor 0xffffffff) in low 32.
    ["2001:0:4136:e378:8000:63bf:5601:5601", "169.254.0.0/16"],
  ];

  for (const [ip, expected] of smuggled) {
    it(`blocks ${ip} via its embedded IPv4 (${expected})`, () => {
      expect(findBlockingCidr({ ip, denyCidrs: v4Deny })).toBe(expected);
    });
  }

  it("blocks the hex-mapped metadata IP with the DEFAULT denylist", () => {
    expect(
      findBlockingCidr({
        ip: "::ffff:a9fe:a9fe",
        denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
      }),
    ).toBe("169.254.0.0/16");
    expect(
      findBlockingCidr({
        ip: "64:ff9b::a9fe:a9fe",
        denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
      }),
    ).toBe("169.254.0.0/16");
  });

  it("still matches the IPv6 form against v6 ranges", () => {
    expect(
      findBlockingCidr({
        ip: "::ffff:a9fe:a9fe",
        denyCidrs: ["::ffff:0:0/96"],
      }),
    ).toBe("::ffff:0:0/96");
  });

  it("does not over-block: embedded public IPv4 and plain IPv6 stay allowed", () => {
    expect(
      findBlockingCidr({ ip: "::ffff:8.8.8.8", denyCidrs: v4Deny }),
    ).toBeNull();
    expect(
      findBlockingCidr({ ip: "64:ff9b::808:808", denyCidrs: v4Deny }),
    ).toBeNull();
    expect(
      findBlockingCidr({ ip: "2002:808:808::1", denyCidrs: v4Deny }),
    ).toBeNull();
    expect(
      findBlockingCidr({ ip: "2001:4860:4860::8888", denyCidrs: v4Deny }),
    ).toBeNull();
    // `::` and `::1` are IPv6 special addresses, not embedded IPv4.
    expect(
      findBlockingCidr({ ip: "::1", denyCidrs: ["0.0.0.0/8"] }),
    ).toBeNull();
    expect(findBlockingCidr({ ip: "::", denyCidrs: ["0.0.0.0/8"] })).toBeNull();
  });

  it("rejects a hostname that resolves to a hex-mapped metadata IP", async () => {
    await expect(
      resolveAndValidateHost({
        host: "evil.example",
        lookupFn: async () => [{ address: "::ffff:a9fe:a9fe", family: 6 }],
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("rejects a bracketed mapped-IPv6 literal (WHATWG URL hostname form)", async () => {
    const { hostname } = new URL("http://[::ffff:169.254.169.254]/");
    expect(hostname).toBe("[::ffff:a9fe:a9fe]");
    await expect(
      resolveAndValidateHost({ host: hostname }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });
});

describe("resolveAndValidateHost", () => {
  it("rejects a bare metadata IP literal", async () => {
    await expect(
      resolveAndValidateHost({ host: "169.254.169.254" }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("allows a bare RFC1918 IP literal (internal probing stays allowed)", async () => {
    const target = await resolveAndValidateHost({ host: "10.0.0.5" });
    expect(target.ip).toBe("10.0.0.5");
    expect(target.family).toBe(4);
  });

  it("rejects a hostname that resolves to the metadata IP (DNS-based SSRF)", async () => {
    await expect(
      resolveAndValidateHost({
        host: "evil.example.com",
        lookupFn: async () => [{ address: "169.254.169.254", family: 4 }],
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("rejects when ANY resolved address is denied (rebind/confusion guard)", async () => {
    await expect(
      resolveAndValidateHost({
        host: "mixed.example.com",
        lookupFn: async () => [
          { address: "93.184.216.34", family: 4 },
          { address: "169.254.169.254", family: 4 },
        ],
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("returns the resolved IP to pin to for an allowed host", async () => {
    const target = await resolveAndValidateHost({
      host: "good.example.com",
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
    });
    expect(target.ip).toBe("93.184.216.34");
    expect(target.host).toBe("good.example.com");
  });

  it("honors operator-extended denylist (e.g. blocking an internal range)", async () => {
    await expect(
      resolveAndValidateHost({
        host: "internal.example.com",
        denyCidrs: [...DEFAULT_EGRESS_DENY_CIDRS, "10.0.0.0/8"],
        lookupFn: async () => [{ address: "10.5.5.5", family: 4 }],
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("strips IPv6 brackets and rejects a bracketed link-local literal", async () => {
    await expect(
      resolveAndValidateHost({ host: "[fe80::1]" }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });
});

describe("pinUrlToIp", () => {
  it("rewrites the host to the IP, preserving path/query/port", () => {
    expect(pinUrlToIp("https://example.com/healthz?x=1", "93.184.216.34")).toBe(
      "https://93.184.216.34/healthz?x=1",
    );
    expect(pinUrlToIp("http://example.com:8080/a", "10.0.0.1")).toBe(
      "http://10.0.0.1:8080/a",
    );
  });

  it("brackets IPv6 literals", () => {
    expect(pinUrlToIp("https://example.com/x", "2606:2800:220::1")).toBe(
      "https://[2606:2800:220::1]/x",
    );
  });
});
