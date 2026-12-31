import { describe, expect, it, mock } from "bun:test";
import type { CacheProvider } from "@checkstack/cache-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { ExpiryCollector } from "./expiry-collector";
import { iananBootstrap, rdapExampleCom } from "./fixtures";
import {
  daysUntil,
  findRdapBaseUrl,
  indexBootstrap,
  bootstrapSchema,
  normalizeDomain,
  parseRdapDomain,
  rdapDomainSchema,
  rdapDomainUrl,
} from "./rdap";
import { DomainHealthCheckStrategy } from "./strategy";

function memoryCache(): CacheProvider & { store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return {
    store,
    get: async <T>({ key }: { key: string }) => store.get(key) as T | undefined,
    set: async ({ key, value }) => void store.set(key, value),
    delete: async ({ key }) => void store.delete(key),
    deleteByPrefix: async () => 0,
    has: async ({ key }) => store.has(key),
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/rdap+json" } });
}

function fakeFetch(handler: (url: string) => Response): typeof fetch & { calls: string[] } {
  const calls: string[] = [];
  const fn = async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return handler(url);
  };
  return Object.assign(fn as unknown as typeof fetch, { calls });
}

const registry = (url: string): Response => {
  if (url.endsWith("dns.json")) return json(iananBootstrap);
  if (url.endsWith("/domain/example.com")) return json(rdapExampleCom);
  if (url.endsWith("/domain/gone.com")) return json({ errorCode: 404 }, 404);
  if (url.endsWith("/domain/limited.com")) return json({}, 429);
  if (url.endsWith("/domain/broken.com")) return json({}, 503);
  return json({}, 404);
};

async function lookupWith({
  domain,
  fetchImpl,
  cache,
  config = {},
}: {
  domain: string;
  fetchImpl: typeof fetch;
  cache?: CacheProvider;
  config?: Record<string, unknown>;
}) {
  const strategy = new DomainHealthCheckStrategy({
    logger: createMockLogger(),
    cache,
    fetchImpl,
    bootstrapUrl: "https://bootstrap.invalid/dns.json",
  });
  const connected = await strategy.createClient({ config });
  return connected.client.exec({ domain });
}

describe("rdap parsing", () => {
  it("extracts expiry, registrar, statuses and sorted nameservers", () => {
    const parsed = parseRdapDomain({ domain: rdapDomainSchema.parse(rdapExampleCom) });
    expect(parsed.expiresAt).toBe("2030-08-13T04:00:00.000Z");
    expect(parsed.registeredAt).toBe("1995-08-14T04:00:00.000Z");
    expect(parsed.registrar).toBe("RESERVED-Internet Assigned Numbers Authority");
    expect(parsed.statuses).toEqual(["client delete prohibited", "client transfer prohibited"]);
    expect(parsed.nameservers).toEqual(["a.iana-servers.net", "b.iana-servers.net"]);
  });

  it("falls back to the IANA registrar id and tolerates missing parts", () => {
    const parsed = parseRdapDomain({
      domain: rdapDomainSchema.parse({ entities: [{ roles: ["registrar"], publicIds: [{ type: "x", identifier: "376" }] }] }),
    });
    expect(parsed.registrar).toBe("376");
    expect(parsed.expiresAt).toBeUndefined();
    expect(parsed.nameservers).toEqual([]);
  });

  it("finds the bootstrap server by longest suffix, https first", () => {
    const index = indexBootstrap({ bootstrap: bootstrapSchema.parse(iananBootstrap) });
    expect(findRdapBaseUrl({ index, domain: "www.example.com" })).toBe("https://rdap.verisign.com/com/v1/");
    expect(findRdapBaseUrl({ index, domain: "a.test" })).toBe("https://rdap.invalid/");
    expect(findRdapBaseUrl({ index, domain: "a.unknown" })).toBeUndefined();
    const multi = { "co.uk": ["https://co/"], uk: ["https://uk/"] };
    expect(findRdapBaseUrl({ index: multi, domain: "x.co.uk" })).toBe("https://co/");
  });

  it("builds URLs, normalizes IDN and counts days", () => {
    expect(rdapDomainUrl({ baseUrl: "https://r/v1", domain: "a.com" })).toBe("https://r/v1/domain/a.com");
    expect(normalizeDomain({ input: " Bücher.example. " })).toBe("xn--bcher-kva.example");
    expect(normalizeDomain({ input: "nodots" })).toBeUndefined();
    expect(normalizeDomain({ input: "bad host.com" })).toBeUndefined();
    expect(daysUntil({ expiresAt: "2030-01-02T00:00:00Z", now: Date.parse("2030-01-01T00:00:00Z") })).toBe(1);
    expect(daysUntil({ expiresAt: "2030-01-01T00:00:00Z", now: Date.parse("2030-01-03T12:00:00Z") })).toBe(-3);
  });
});

describe("domain strategy", () => {
  it("looks the domain up through the bootstrap", async () => {
    const f = fakeFetch(registry);
    const result = await lookupWith({ domain: "Example.com", fetchImpl: f });
    expect(result.error).toBeUndefined();
    expect(result.registered).toBe(true);
    expect(result.daysRemaining).toBeGreaterThan(1000);
    expect(result.registrar).toContain("Internet Assigned Numbers");
    expect(f.calls).toEqual([
      "https://bootstrap.invalid/dns.json",
      "https://rdap.verisign.com/com/v1/domain/example.com",
    ]);
  });

  it("serves repeat lookups from the shared cache and recomputes the days", async () => {
    const cache = memoryCache();
    const f = fakeFetch(registry);
    await lookupWith({ domain: "example.com", fetchImpl: f, cache });
    const second = await lookupWith({ domain: "example.com", fetchImpl: f, cache });
    expect(second.cached).toBe(true);
    expect(second.daysRemaining).toBeGreaterThan(1000);
    expect(f.calls).toHaveLength(2);
    // The bootstrap is cached for other domains too.
    await lookupWith({ domain: "gone.com", fetchImpl: f, cache });
    expect(f.calls.filter((c) => c.endsWith("dns.json"))).toHaveLength(1);
  });

  it("a registry 404 is a completed probe: not registered, no error", async () => {
    const result = await lookupWith({ domain: "gone.com", fetchImpl: fakeFetch(registry) });
    expect(result.error).toBeUndefined();
    expect(result.registered).toBe(false);
  });

  it("rate limiting, server errors, unknown TLDs and bad input are transport failures", async () => {
    expect((await lookupWith({ domain: "limited.com", fetchImpl: fakeFetch(registry) })).error).toContain("429");
    expect((await lookupWith({ domain: "broken.com", fetchImpl: fakeFetch(registry) })).error).toContain("503");
    expect((await lookupWith({ domain: "a.unknown", fetchImpl: fakeFetch(registry) })).error).toContain("No RDAP service");
    expect((await lookupWith({ domain: "nodots", fetchImpl: fakeFetch(registry) })).error).toContain("not a valid domain");
    const refused = fakeFetch(() => {
      throw new Error("connect ECONNREFUSED");
    });
    expect((await lookupWith({ domain: "example.com", fetchImpl: refused })).error).toContain("ECONNREFUSED");
  });

  it("an explicit RDAP server skips the bootstrap", async () => {
    const f = fakeFetch(registry);
    await lookupWith({ domain: "example.com", fetchImpl: f, config: { rdapServerUrl: "https://my.rdap/" } });
    expect(f.calls).toEqual(["https://my.rdap/domain/example.com"]);
  });
});

describe("expiry collector", () => {
  const base = { registered: true, statuses: ["active"], nameservers: ["ns1.x"], cached: false };

  it("exposes the metrics and never fails on an expired domain", async () => {
    const outcome = await new ExpiryCollector().execute({
      config: { domain: "example.com" },
      client: { exec: mock(async () => ({ ...base, daysRemaining: -5, expiresAt: "2020-01-01T00:00:00.000Z", registrar: "R" })) },
      pluginId: "healthcheck-domain",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.daysRemaining).toBe(-5);
    expect(outcome.result.registrar).toBe("R");
  });

  it("an unregistered domain is a metric", async () => {
    const outcome = await new ExpiryCollector().execute({
      config: { domain: "gone.com" },
      client: { exec: async () => ({ ...base, registered: false, statuses: [], nameservers: [] }) },
      pluginId: "healthcheck-domain",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.registered).toBe(false);
  });

  it("forwards only a real transport error and refuses an empty domain", async () => {
    const failing = await new ExpiryCollector().execute({
      config: { domain: "a.com" },
      client: { exec: async () => ({ ...base, error: "timed out" }) },
      pluginId: "healthcheck-domain",
    });
    expect(failing.error).toBe("timed out");
    const exec = mock(async () => base);
    const empty = await new ExpiryCollector().execute({ config: { domain: " " }, client: { exec }, pluginId: "x" });
    expect(empty.error).toContain("Rendered domain is empty");
    expect(exec).not.toHaveBeenCalled();
  });
});
