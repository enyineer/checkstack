import { describe, it, expect } from "bun:test";
import { createWebhookFetch, urlHostForLog, validateWebhookUrl } from "./egress";

/** A lookup stub that always resolves a host to the given IP. */
function lookupTo(address: string, family = 4) {
  return () => Promise.resolve([{ address, family }]);
}

describe("validateWebhookUrl", () => {
  it("rejects a non-http(s) protocol", async () => {
    const result = await validateWebhookUrl({ url: "ftp://example.com/hook" });
    expect(result.ok).toBe(false);
  });

  it("rejects a malformed URL", async () => {
    const result = await validateWebhookUrl({ url: "not a url" });
    expect(result.ok).toBe(false);
  });

  it("rejects an IPv4 loopback literal", async () => {
    const result = await validateWebhookUrl({ url: "http://127.0.0.1/hook" });
    expect(result.ok).toBe(false);
  });

  it("rejects an IPv6 loopback literal", async () => {
    const result = await validateWebhookUrl({ url: "http://[::1]/hook" });
    expect(result.ok).toBe(false);
  });

  it("rejects the 0.0.0.0/8 'this host' alias", async () => {
    const result = await validateWebhookUrl({ url: "http://0.0.0.0/hook" });
    expect(result.ok).toBe(false);
  });

  it("rejects the cloud metadata endpoint", async () => {
    const result = await validateWebhookUrl({
      url: "http://169.254.169.254/latest/meta-data",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a link-local literal", async () => {
    const result = await validateWebhookUrl({ url: "http://169.254.1.1/hook" });
    expect(result.ok).toBe(false);
  });

  it("allows an RFC1918 literal (self-hosted internal receiver)", async () => {
    // Policy: internal RFC1918 hosts are legitimate self-hosted receivers.
    expect((await validateWebhookUrl({ url: "http://10.0.0.5/hook" })).ok).toBe(
      true,
    );
    expect(
      (await validateWebhookUrl({ url: "http://192.168.1.10/hook" })).ok,
    ).toBe(true);
    expect(
      (await validateWebhookUrl({ url: "http://172.16.4.4/hook" })).ok,
    ).toBe(true);
  });

  it("allows a hostname that resolves to an RFC1918 address", async () => {
    const result = await validateWebhookUrl({
      url: "https://gotify.internal.example.com/message",
      lookupFn: lookupTo("192.168.1.10"),
    });
    expect(result.ok).toBe(true);
  });

  it("rejects a public hostname that resolves to loopback", async () => {
    const result = await validateWebhookUrl({
      url: "https://sneaky.example.com/hook",
      lookupFn: lookupTo("127.0.0.1"),
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a public hostname that resolves to the metadata endpoint", async () => {
    const result = await validateWebhookUrl({
      url: "https://sneaky.example.com/hook",
      lookupFn: lookupTo("169.254.169.254"),
    });
    expect(result.ok).toBe(false);
  });

  it("allows a public hostname that resolves to a public IP", async () => {
    const result = await validateWebhookUrl({
      url: "https://hooks.example.com/hook",
      lookupFn: lookupTo("93.184.216.34"),
    });
    expect(result.ok).toBe(true);
  });

  it("allows a public IPv4 literal", async () => {
    const result = await validateWebhookUrl({ url: "https://8.8.8.8/hook" });
    expect(result.ok).toBe(true);
  });
});

describe("webhook failure kind", () => {
  it("a name that does not resolve may be tried again", async () => {
    const result = await validateWebhookUrl({
      url: "https://hooks.example.com/secret-path",
      lookupFn: () => Promise.reject(new Error("EAI_AGAIN")),
    });
    expect(result).toMatchObject({ ok: false, failure: "retryable" });
  });

  it("a refused address or an unusable URL may not", async () => {
    for (const url of ["http://127.0.0.1/hook", "ftp://example.com/hook", "not a url"]) {
      expect(await validateWebhookUrl({ url })).toMatchObject({ ok: false, failure: "permanent" });
    }
  });
});

describe("urlHostForLog", () => {
  it("never shows the path or query, which carry the credential", () => {
    expect(urlHostForLog({ url: "https://hooks.example.com:8443/T1/B2/token?key=k" })).toBe(
      "hooks.example.com:8443",
    );
    expect(urlHostForLog({ url: "https//token" })).toBe("(invalid URL)");
  });
});

describe("createWebhookFetch response size", () => {
  const fetchAnswering = (response: Response) =>
    createWebhookFetch({
      logger: { debug() {}, info() {}, warn() {}, error() {} },
      lookupFn: lookupTo("203.0.113.10"),
      fetchImpl: (async () => response) as unknown as typeof fetch,
      maxResponseBytes: 100,
    });

  it("stops reading an answer that never ends", async () => {
    let chunks = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks++;
        controller.enqueue(new Uint8Array(60));
      },
    });
    const response = await fetchAnswering(new Response(endless))("https://hooks.example.com/x");
    await expect(response.text()).rejects.toThrow("too large");
    expect(chunks).toBeLessThan(10);
  });

  it("passes a normal answer through", async () => {
    const response = await fetchAnswering(Response.json({ id: 1 }, { status: 201 }))("https://hooks.example.com/x");
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: 1 });
  });
});
