import { describe, expect, it, mock } from "bun:test";
import {
  ConsistencyCollector,
  summarizeConsistency,
} from "./consistency-collector";
import { DnsHealthCheckStrategy, type DnsResolver } from "./strategy";
import type { RawDnsAnswer, RawDnsQuery } from "./dns-wire";
import type { DnsNameserverAnswer } from "./transport-client";

function answer({
  nameserver,
  values,
  error,
  rcode = "NOERROR",
}: {
  nameserver: string;
  values: string[];
  error?: string;
  rcode?: string;
}): DnsNameserverAnswer {
  return { nameserver, address: nameserver, values, rcode, ...(error ? { error } : {}) };
}

describe("summarizeConsistency", () => {
  it("is consistent when every answering server returns the same set, in any order", () => {
    const summary = summarizeConsistency({
      answers: [
        answer({ nameserver: "a", values: ["1.1.1.1", "2.2.2.2"] }),
        answer({ nameserver: "b", values: ["2.2.2.2", "1.1.1.1"] }),
      ],
    });
    expect(summary).toEqual({
      consistent: true,
      distinctAnswers: 1,
      answeredCount: 2,
      unreachableCount: 0,
    });
  });

  it("reports distinct answers when a server drifts", () => {
    const summary = summarizeConsistency({
      answers: [
        answer({ nameserver: "a", values: ["1.1.1.1"] }),
        answer({ nameserver: "b", values: ["9.9.9.9"] }),
        answer({ nameserver: "c", values: ["1.1.1.1"] }),
      ],
    });
    expect(summary.consistent).toBe(false);
    expect(summary.distinctAnswers).toBe(2);
  });

  it("an NXDOMAIN on one server differs from an answer on another", () => {
    const summary = summarizeConsistency({
      answers: [
        answer({ nameserver: "a", values: ["1.1.1.1"] }),
        answer({ nameserver: "b", values: [], rcode: "NXDOMAIN" }),
      ],
    });
    expect(summary.consistent).toBe(false);
  });

  it("unreachable servers are counted but do not make the rest inconsistent", () => {
    const summary = summarizeConsistency({
      answers: [
        answer({ nameserver: "a", values: ["1.1.1.1"] }),
        answer({ nameserver: "b", values: [], error: "timed out" }),
      ],
    });
    expect(summary.consistent).toBe(true);
    expect(summary.unreachableCount).toBe(1);
    expect(summary.answeredCount).toBe(1);
  });
});

const baseAnswer: RawDnsAnswer = {
  values: [],
  rcode: "NOERROR",
  authoritative: true,
  authenticatedData: false,
  responseMs: 2,
};

function resolverWith(overrides: Partial<DnsResolver>): () => DnsResolver {
  return () => ({
    setServers: mock(() => {}),
    resolve4: mock(() => Promise.resolve([])),
    resolve6: mock(() => Promise.resolve([])),
    resolveCname: mock(() => Promise.resolve([])),
    resolveMx: mock(() => Promise.resolve([])),
    resolveTxt: mock(() => Promise.resolve([])),
    resolveNs: mock(() => Promise.resolve([])),
    resolveSoa: mock(() => Promise.reject(new Error("x"))),
    resolveSrv: mock(() => Promise.resolve([])),
    resolveCaa: mock(() => Promise.resolve([])),
    resolvePtr: mock(() => Promise.resolve([])),
    ...overrides,
  });
}

async function runConsistency({
  resolver,
  rawQuery,
  config,
}: {
  resolver: Partial<DnsResolver>;
  rawQuery: RawDnsQuery;
  config: {
    hostname: string;
    recordType?: "A" | "SOA";
    zone?: string;
    nameservers?: string[];
  };
}) {
  const strategy = new DnsHealthCheckStrategy(resolverWith(resolver), rawQuery);
  const collector = new ConsistencyCollector();
  const connected = await strategy.createClient({ config: { timeout: 1000 } });
  return collector.execute({
    config: { recordType: "A", ...config },
    client: connected.client,
    pluginId: "healthcheck-dns",
  });
}

describe("ConsistencyCollector discovery", () => {
  const notFound = Object.assign(new Error("queryNs ENODATA"), { code: "ENODATA" });

  it("walks up from the host to the zone, resolves each NS and asks without recursion", async () => {
    const resolveNs = mock((name: string) =>
      name === "example.com"
        ? Promise.resolve(["ns1.example.com", "ns2.example.com"])
        : Promise.reject(notFound),
    );
    const resolve4 = mock((name: string) =>
      Promise.resolve([name === "ns1.example.com" ? "192.0.2.1" : "192.0.2.2"]),
    );
    const rawQuery = mock(({ server }: { server: { host: string } }) =>
      Promise.resolve({
        ...baseAnswer,
        values: [server.host === "192.0.2.2" ? "10.0.0.2" : "10.0.0.1"],
      }),
    ) as unknown as RawDnsQuery;

    const outcome = await runConsistency({
      resolver: { resolveNs, resolve4 },
      rawQuery,
      config: { hostname: "www.example.com" },
    });

    expect(outcome.error).toBeUndefined();
    expect(outcome.result.zone).toBe("example.com");
    expect(outcome.result.nameserverCount).toBe(2);
    expect(outcome.result.consistent).toBe(false);
    expect(outcome.result.distinctAnswers).toBe(2);
    const detail = JSON.parse(outcome.result.perNameserver) as DnsNameserverAnswer[];
    expect(detail.map((entry) => entry.nameserver)).toEqual(["ns1.example.com", "ns2.example.com"]);
    expect(detail[1]?.values).toEqual(["10.0.0.2"]);
    expect(rawQuery).toHaveBeenCalledWith(
      expect.objectContaining({ recursionDesired: false, dnssec: false }),
    );
  });

  it("agreeing servers are consistent", async () => {
    const outcome = await runConsistency({
      resolver: {},
      rawQuery: () => Promise.resolve({ ...baseAnswer, values: ["10.0.0.1"] }),
      config: { hostname: "www.example.com", nameservers: ["192.0.2.1", "192.0.2.2:5353"] },
    });
    expect(outcome.result.consistent).toBe(true);
    expect(outcome.result.nameserverCount).toBe(2);
  });

  it("one unreachable server is a metric, not a failure", async () => {
    const outcome = await runConsistency({
      resolver: {},
      rawQuery: ({ server }) =>
        server.host === "192.0.2.9"
          ? Promise.reject(new Error("timed out"))
          : Promise.resolve({ ...baseAnswer, values: ["10.0.0.1"] }),
      config: { hostname: "www.example.com", nameservers: ["192.0.2.1", "192.0.2.9"] },
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.unreachableCount).toBe(1);
    expect(outcome.result.answeredCount).toBe(1);
  });

  it("no server answering at all is a transport failure", async () => {
    const outcome = await runConsistency({
      resolver: {},
      rawQuery: () => Promise.reject(new Error("timed out")),
      config: { hostname: "www.example.com", nameservers: ["192.0.2.1"] },
    });
    expect(outcome.error).toContain("No authoritative nameserver");
  });

  it("a zone with no discoverable nameservers is a transport failure", async () => {
    const outcome = await runConsistency({
      resolver: { resolveNs: mock(() => Promise.reject(notFound)) },
      rawQuery: () => Promise.resolve(baseAnswer),
      config: { hostname: "nonexistent.example" },
    });
    expect(outcome.error).toContain("Could not find the authoritative nameservers");
  });

  it("an empty rendered hostname is refused before any query", async () => {
    const rawQuery = mock(() => Promise.resolve(baseAnswer));
    const outcome = await runConsistency({
      resolver: {},
      rawQuery,
      config: { hostname: "  " },
    });
    expect(outcome.error).toContain("Rendered hostname is empty");
    expect(rawQuery).not.toHaveBeenCalled();
  });
});
