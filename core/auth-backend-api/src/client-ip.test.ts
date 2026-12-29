import { describe, expect, it } from "bun:test";
import { PEER_IP_HEADER } from "@checkstack/backend-api";
import { clientIpForLimits, parseTrustedProxyHops, resolveClientIp } from "./client-ip";

const headersOf = (init: Record<string, string>) => new Headers(init);

describe("parseTrustedProxyHops", () => {
  it("returns undefined when unset or invalid (legacy behavior)", () => {
    expect(parseTrustedProxyHops({ raw: undefined })).toBeUndefined();
    expect(parseTrustedProxyHops({ raw: "" })).toBeUndefined();
    expect(parseTrustedProxyHops({ raw: "abc" })).toBeUndefined();
    expect(parseTrustedProxyHops({ raw: "0" })).toBeUndefined();
    expect(parseTrustedProxyHops({ raw: "-1" })).toBeUndefined();
    expect(parseTrustedProxyHops({ raw: "1.5" })).toBeUndefined();
  });

  it("parses a positive integer", () => {
    expect(parseTrustedProxyHops({ raw: "1" })).toBe(1);
    expect(parseTrustedProxyHops({ raw: " 2 " })).toBe(2);
  });
});

describe("resolveClientIp", () => {
  it("default mode keeps the historical first-entry behavior", () => {
    expect(
      resolveClientIp({
        headers: headersOf({ "x-forwarded-for": "1.1.1.1, 10.0.0.1" }),
        trustedProxyHops: undefined,
      }),
    ).toBe("1.1.1.1");
  });

  it("default mode falls back to x-real-ip", () => {
    expect(
      resolveClientIp({
        headers: headersOf({ "x-real-ip": "2.2.2.2" }),
        trustedProxyHops: undefined,
      }),
    ).toBe("2.2.2.2");
    expect(
      resolveClientIp({ headers: headersOf({}), trustedProxyHops: undefined }),
    ).toBeUndefined();
  });

  it("trusted-hop mode ignores client-supplied leftmost entries", () => {
    // Client spoofs "6.6.6.6"; the single trusted proxy appends the real peer.
    expect(
      resolveClientIp({
        headers: headersOf({ "x-forwarded-for": "6.6.6.6, 3.3.3.3" }),
        trustedProxyHops: 1,
      }),
    ).toBe("3.3.3.3");
  });

  it("trusted-hop mode counts N entries from the right", () => {
    expect(
      resolveClientIp({
        headers: headersOf({
          "x-forwarded-for": "6.6.6.6, 3.3.3.3, 10.0.0.2",
        }),
        trustedProxyHops: 2,
      }),
    ).toBe("3.3.3.3");
  });

  it("trusted-hop mode uses the leftmost entry when the chain is short", () => {
    expect(
      resolveClientIp({
        headers: headersOf({ "x-forwarded-for": "3.3.3.3" }),
        trustedProxyHops: 3,
      }),
    ).toBe("3.3.3.3");
  });

  it("trusted-hop mode does not trust x-real-ip without a forwarded chain", () => {
    expect(
      resolveClientIp({
        headers: headersOf({ "x-real-ip": "6.6.6.6" }),
        trustedProxyHops: 1,
      }),
    ).toBeUndefined();
  });
});

describe("clientIpForLimits", () => {
  const PEER = { [PEER_IP_HEADER]: "198.51.100.7" };
  const limitsIp = (init: Record<string, string>, trustedProxyHops?: number) =>
    clientIpForLimits({ headers: headersOf(init), trustedProxyHops });

  it("falls back to the connection's own address", () => {
    expect(limitsIp(PEER)).toBe("198.51.100.7");
    expect(limitsIp(PEER, 1)).toBe("198.51.100.7");
    expect(limitsIp({ ...PEER, "x-forwarded-for": "unknown" })).toBe("198.51.100.7");
    expect(limitsIp({})).toBeUndefined();
  });

  it("uses the forwarded address, without a port", () => {
    expect(limitsIp({ ...PEER, "x-forwarded-for": "203.0.113.5:4711" })).toBe("203.0.113.5");
    expect(limitsIp({ ...PEER, "x-forwarded-for": "[2001:db8::1]:443" })).toBe("2001:db8::1");
    expect(limitsIp({ ...PEER, "x-forwarded-for": "6.6.6.6, 203.0.113.5" }, 1)).toBe("203.0.113.5");
  });
});
