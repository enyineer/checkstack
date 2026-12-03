import { describe, it, expect } from "bun:test";
import { proxyEnvAppliesTo } from "./egress-proxy-env";

const applies = (url: string, env: Record<string, string>) =>
  proxyEnvAppliesTo({ url: new URL(url), env });

describe("proxyEnvAppliesTo", () => {
  it("is false with no proxy configured", () => {
    expect(applies("https://api.example.com/", {})).toBe(false);
  });

  it("uses HTTP_PROXY for http and either variable for https", () => {
    expect(applies("http://a.example/", { HTTP_PROXY: "http://p:3128" })).toBe(true);
    expect(applies("http://a.example/", { HTTPS_PROXY: "http://p:3128" })).toBe(false);
    expect(applies("https://a.example/", { HTTPS_PROXY: "http://p:3128" })).toBe(true);
    expect(applies("https://a.example/", { HTTP_PROXY: "http://p:3128" })).toBe(true);
  });

  it("reads lowercase variables too", () => {
    expect(applies("https://a.example/", { https_proxy: "http://p:3128" })).toBe(true);
  });

  it("honors NO_PROXY exact, suffix, wildcard, and port entries", () => {
    const env = { HTTPS_PROXY: "http://p:3128" };
    expect(applies("https://a.example/", { ...env, NO_PROXY: "a.example" })).toBe(false);
    expect(applies("https://x.a.example/", { ...env, NO_PROXY: ".a.example" })).toBe(false);
    expect(applies("https://x.a.example/", { ...env, NO_PROXY: "a.example" })).toBe(false);
    expect(applies("https://nota.example/", { ...env, NO_PROXY: "a.example" })).toBe(true);
    expect(applies("https://a.example/", { ...env, NO_PROXY: "*" })).toBe(false);
    expect(applies("https://a.example/", { ...env, no_proxy: "b.example, a.example" })).toBe(false);
    expect(applies("https://a.example:8443/", { ...env, NO_PROXY: "a.example:8443" })).toBe(false);
    expect(applies("https://a.example/", { ...env, NO_PROXY: "a.example:8443" })).toBe(true);
    expect(applies("https://[::1]:8443/", { ...env, NO_PROXY: "[::1]:8443" })).toBe(false);
  });
});
