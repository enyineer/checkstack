import { describe, expect, it } from "bun:test";
import { FlowCookieJar } from "./flow-cookie-jar";

describe("FlowCookieJar (RFC 6265 scoping)", () => {
  it("sends a host-only cookie to its host and not to a subdomain or another host", () => {
    const jar = new FlowCookieJar();
    jar.store({ url: "https://app.example.com/login", setCookies: ["sid=1; Path=/"] });
    expect(jar.headerFor({ url: "https://app.example.com/x" })).toBe("sid=1");
    expect(jar.headerFor({ url: "https://deep.app.example.com/x" })).toBeUndefined();
    expect(jar.headerFor({ url: "https://other.example.com/x" })).toBeUndefined();
    expect(jar.headerFor({ url: "https://evil.test/x" })).toBeUndefined();
  });

  it("shares a Domain cookie with subdomains", () => {
    const jar = new FlowCookieJar();
    jar.store({
      url: "https://app.example.com/",
      setCookies: ["sso=abc; Domain=example.com; Path=/"],
    });
    expect(jar.headerFor({ url: "https://api.example.com/" })).toBe("sso=abc");
    expect(jar.headerFor({ url: "https://example.org/" })).toBeUndefined();
  });

  it("rejects a cookie for a domain the response host does not own and for a public suffix", () => {
    const jar = new FlowCookieJar();
    jar.store({ url: "https://a.example.com/", setCookies: ["x=1; Domain=other.com"] });
    jar.store({ url: "https://a.example.com/", setCookies: ["y=1; Domain=com"] });
    expect(jar.headerFor({ url: "https://other.com/" })).toBeUndefined();
    expect(jar.headerFor({ url: "https://b.com/" })).toBeUndefined();
  });

  it("honours Path and Secure", () => {
    const jar = new FlowCookieJar();
    jar.store({
      url: "https://x.test/api/login",
      setCookies: ["p=1; Path=/api", "s=2; Path=/; Secure"],
    });
    expect(jar.headerFor({ url: "https://x.test/api/me" })).toBe("p=1; s=2");
    expect(jar.headerFor({ url: "https://x.test/other" })).toBe("s=2");
    expect(jar.headerFor({ url: "http://x.test/api/me" })).toBe("p=1");
  });

  it("drops an expired cookie and reads a cookie value", () => {
    const jar = new FlowCookieJar();
    jar.store({ url: "https://x.test/", setCookies: ["gone=1; Max-Age=0", "keep=2"] });
    expect(jar.headerFor({ url: "https://x.test/" })).toBe("keep=2");
    expect(jar.valueOf({ url: "https://x.test/", name: "keep" })).toBe("2");
    expect(jar.valueOf({ url: "https://y.test/", name: "keep" })).toBeUndefined();
  });

  it("works for localhost and IP hosts", () => {
    const jar = new FlowCookieJar();
    jar.store({ url: "http://127.0.0.1:8080/", setCookies: ["a=1"] });
    jar.store({ url: "http://localhost:3000/", setCookies: ["b=2"] });
    expect(jar.headerFor({ url: "http://127.0.0.1:9999/x" })).toBe("a=1");
    expect(jar.headerFor({ url: "http://localhost/x" })).toBe("b=2");
  });
});
