import { afterEach, describe, expect, it } from "bun:test";
import { createExternalFetch } from "./external-fetch";

type CapturedInit = RequestInit & { proxy?: string };

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function capture(): CapturedInit[] {
  const calls: CapturedInit[] = [];
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push((init ?? {}) as CapturedInit);
    return new Response("ok");
  }) as typeof fetch;
  return calls;
}

describe("createExternalFetch", () => {
  it("applies a configured proxy through Bun's fetch proxy option", async () => {
    const calls = capture();
    const external = createExternalFetch({
      proxyUrl: "http://proxy:3128",
      env: {},
    });
    await external("https://api.github.com/repos/enyineer/checkstack/releases");
    expect(calls[0]?.proxy).toBe("http://proxy:3128");
  });

  it("bypasses the configured proxy for a host in noProxy", async () => {
    const calls = capture();
    const external = createExternalFetch({
      proxyUrl: "http://proxy:3128",
      noProxy: "api.github.com, .internal",
      env: {},
    });
    await external("https://api.github.com/repos/enyineer/checkstack/releases");
    expect(calls[0]?.proxy).toBeUndefined();
  });

  it("still proxies a host not in noProxy", async () => {
    const calls = capture();
    const external = createExternalFetch({
      proxyUrl: "http://proxy:3128",
      noProxy: ".internal",
      env: {},
    });
    await external("https://api.github.com/x");
    expect(calls[0]?.proxy).toBe("http://proxy:3128");
  });

  it("falls back to the HTTPS_PROXY environment variable", async () => {
    const calls = capture();
    const external = createExternalFetch({
      env: { HTTPS_PROXY: "http://env-proxy:8080" },
    });
    await external("https://api.github.com/x");
    expect(calls[0]?.proxy).toBe("http://env-proxy:8080");
  });

  it("honours NO_PROXY in the environment fallback", async () => {
    const calls = capture();
    const external = createExternalFetch({
      env: {
        HTTPS_PROXY: "http://env-proxy:8080",
        NO_PROXY: "api.github.com",
      },
    });
    await external("https://api.github.com/x");
    expect(calls[0]?.proxy).toBeUndefined();
  });

  it("sends no Checkstack auth header, sets the User-Agent and a timeout", async () => {
    const calls = capture();
    const external = createExternalFetch({
      userAgent: "checkstack-update-check/1.0.0",
      timeoutMs: 5000,
      env: {},
    });
    await external("https://api.github.com/x", {
      headers: { "x-custom": "1" },
    });
    const headers = new Headers(calls[0]?.headers);
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("user-agent")).toBe("checkstack-update-check/1.0.0");
    expect(headers.get("x-custom")).toBe("1");
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps a caller-provided signal", async () => {
    const calls = capture();
    const controller = new AbortController();
    const external = createExternalFetch({ env: {} });
    await external("https://api.github.com/x", { signal: controller.signal });
    expect(calls[0]?.signal).toBe(controller.signal);
  });
});
