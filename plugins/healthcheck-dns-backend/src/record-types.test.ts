import { describe, expect, it, mock } from "bun:test";
import {
  DnsHealthCheckStrategy,
  formatCaa,
  type DnsResolver,
} from "./strategy";
import { LookupCollector } from "./lookup-collector";
import type { RawDnsQuery } from "./dns-wire";
import { parseServerAddress, toReverseName } from "./dns-wire";

function fakeResolver(overrides: Partial<DnsResolver>): () => DnsResolver {
  return () => ({
    setServers: mock(() => {}),
    resolve4: mock(() => Promise.resolve([])),
    resolve6: mock(() => Promise.resolve([])),
    resolveCname: mock(() => Promise.resolve([])),
    resolveMx: mock(() => Promise.resolve([])),
    resolveTxt: mock(() => Promise.resolve([])),
    resolveNs: mock(() => Promise.resolve([])),
    resolveSoa: mock(() => Promise.reject(new Error("no soa"))),
    resolveSrv: mock(() => Promise.resolve([])),
    resolveCaa: mock(() => Promise.resolve([])),
    resolvePtr: mock(() => Promise.resolve([])),
    ...overrides,
  });
}

async function exec({
  resolver,
  rawQuery,
  request,
  nameserver,
}: {
  resolver: Partial<DnsResolver>;
  rawQuery?: RawDnsQuery;
  request: Parameters<
    Awaited<ReturnType<DnsHealthCheckStrategy["createClient"]>>["client"]["exec"]
  >[0];
  nameserver?: string;
}) {
  const strategy = new DnsHealthCheckStrategy(fakeResolver(resolver), rawQuery);
  const connected = await strategy.createClient({
    config: { timeout: 2000, ...(nameserver ? { nameserver } : {}) },
  });
  return connected.client.exec(request);
}

describe("extra record types", () => {
  it("SOA is one value with every field", async () => {
    const result = await exec({
      resolver: {
        resolveSoa: mock(() =>
          Promise.resolve({
            nsname: "ns1.example.com",
            hostmaster: "hostmaster.example.com",
            serial: 2024010101,
            refresh: 3600,
            retry: 600,
            expire: 86_400,
            minttl: 60,
          }),
        ),
      },
      request: { hostname: "example.com", recordType: "SOA" },
    });
    expect(result.values).toEqual([
      "ns1.example.com hostmaster.example.com 2024010101 3600 600 86400 60",
    ]);
  });

  it("SRV renders priority, weight, port and target", async () => {
    const result = await exec({
      resolver: {
        resolveSrv: mock(() =>
          Promise.resolve([
            { priority: 10, weight: 60, port: 5060, name: "sip.example.com" },
          ]),
        ),
      },
      request: { hostname: "_sip._tcp.example.com", recordType: "SRV" },
    });
    expect(result.values).toEqual(["10 60 5060 sip.example.com"]);
  });

  it("CAA renders flags, tag and value, one per tag", async () => {
    const result = await exec({
      resolver: {
        resolveCaa: mock(() =>
          Promise.resolve([
            { critical: 0, issue: "letsencrypt.org" },
            { critical: 128, iodef: "mailto:sec@example.com" },
          ]),
        ),
      },
      request: { hostname: "example.com", recordType: "CAA" },
    });
    expect(result.values).toEqual([
      '0 issue "letsencrypt.org"',
      '128 iodef "mailto:sec@example.com"',
    ]);
    expect(formatCaa({ record: { critical: 0, issuewild: ";" } })).toEqual([
      '0 issuewild ";"',
    ]);
  });

  it("PTR turns an IP address into its arpa name before asking", async () => {
    const resolvePtr = mock(() => Promise.resolve(["host.example.com"]));
    const result = await exec({
      resolver: { resolvePtr },
      request: { hostname: "192.0.2.10", recordType: "PTR" },
    });
    expect(resolvePtr).toHaveBeenCalledWith("10.2.0.192.in-addr.arpa");
    expect(result.values).toEqual(["host.example.com"]);
  });

  it("NXDOMAIN for a new type is an empty answer, not an error", async () => {
    const notFound = Object.assign(new Error("queryCaa ENODATA"), {
      code: "ENODATA",
    });
    const result = await exec({
      resolver: { resolveCaa: mock(() => Promise.reject(notFound)) },
      request: { hostname: "example.com", recordType: "CAA" },
    });
    expect(result.values).toEqual([]);
    expect(result.error).toBeUndefined();
  });
});

describe("DNSSEC AD flag", () => {
  const baseRequest = {
    hostname: "example.com",
    recordType: "A" as const,
    dnssec: true,
  };

  it("exposes the resolver's AD flag from the wire query", async () => {
    const rawQuery: RawDnsQuery = mock(() =>
      Promise.resolve({
        values: ["192.0.2.1"],
        rcode: "NOERROR",
        authoritative: false,
        authenticatedData: true,
        responseMs: 3,
      }),
    );
    const result = await exec({
      resolver: { resolve4: mock(() => Promise.resolve(["192.0.2.1"])) },
      rawQuery,
      nameserver: "9.9.9.9",
      request: baseRequest,
    });
    expect(result.authenticatedData).toBe(true);
    expect(rawQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        server: { host: "9.9.9.9", port: 53 },
        recursionDesired: true,
        dnssec: true,
      }),
    );
  });

  it("an unvalidated answer is a metric (false), never an error", async () => {
    const result = await exec({
      resolver: { resolve4: mock(() => Promise.resolve(["192.0.2.1"])) },
      rawQuery: () =>
        Promise.resolve({
          values: [],
          rcode: "NOERROR",
          authoritative: false,
          authenticatedData: false,
          responseMs: 1,
        }),
      nameserver: "127.0.0.1:5353",
      request: baseRequest,
    });
    expect(result.authenticatedData).toBe(false);
    expect(result.error).toBeUndefined();
  });

  it("does not ask on the wire unless dnssec is requested", async () => {
    const rawQuery: RawDnsQuery = mock(() => Promise.reject(new Error("no")));
    const result = await exec({
      resolver: { resolve4: mock(() => Promise.resolve(["192.0.2.1"])) },
      rawQuery,
      request: { hostname: "example.com", recordType: "A" },
    });
    expect(result.authenticatedData).toBeUndefined();
    expect(rawQuery).not.toHaveBeenCalled();
  });

  it("an unreachable resolver on the wire is a transport failure", async () => {
    const result = await exec({
      resolver: { resolve4: mock(() => Promise.resolve(["192.0.2.1"])) },
      rawQuery: () => Promise.reject(new Error("timed out")),
      nameserver: "10.255.255.1",
      request: baseRequest,
    });
    expect(result.error).toContain("timed out");
  });

  it("the collector forwards the flag as dnssecValidated and only when asked", async () => {
    const collector = new LookupCollector();
    const exec1 = mock(() =>
      Promise.resolve({ values: ["a"], authenticatedData: true }),
    );
    const on = await collector.execute({
      config: { hostname: "example.com", recordType: "A", checkDnssec: true },
      client: { exec: exec1 },
      pluginId: "t",
    });
    expect(on.result.dnssecValidated).toBe(true);
    expect(exec1).toHaveBeenCalledWith(
      expect.objectContaining({ dnssec: true }),
    );

    const exec2 = mock(() => Promise.resolve({ values: ["a"] }));
    const off = await collector.execute({
      config: { hostname: "example.com", recordType: "A" },
      client: { exec: exec2 },
      pluginId: "t",
    });
    expect(off.result.dnssecValidated).toBeUndefined();
  });
});

describe("wire helpers", () => {
  it("parses nameserver addresses", () => {
    expect(parseServerAddress({ value: "9.9.9.9" })).toEqual({ host: "9.9.9.9", port: 53 });
    expect(parseServerAddress({ value: "127.0.0.1:25053" })).toEqual({ host: "127.0.0.1", port: 25_053 });
    expect(parseServerAddress({ value: "[::1]:5353" })).toEqual({ host: "::1", port: 5353 });
    expect(parseServerAddress({ value: "2001:db8::1" })).toEqual({ host: "2001:db8::1", port: 53 });
    expect(parseServerAddress({ value: "ns.example.com:54" })).toEqual({ host: "ns.example.com", port: 54 });
  });

  it("builds reverse names", () => {
    expect(toReverseName({ address: "192.0.2.10" })).toBe("10.2.0.192.in-addr.arpa");
    expect(toReverseName({ address: "2001:db8::1" })).toBe(
      "1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa",
    );
    expect(toReverseName({ address: "example.com" })).toBeUndefined();
  });
});
