import { describe, expect, it } from "bun:test";
import {
  describeItService,
  freePort,
  itServices,
  runProbe,
  waitFor,
} from "@checkstack/test-utils-backend";
import { LookupCollector } from "./lookup-collector";
import { DnsHealthCheckStrategy } from "./strategy";

// REAL resolver (node:dns Resolver) against the CoreDNS fixture zone
// (test-fixtures/it/coredns). The nameserver is "host:port" because the
// fixture does not listen on 53.

const strategy = new DnsHealthCheckStrategy();
const collector = new LookupCollector();
const { host, port, records } = itServices.dns;
const nameserver = `${host}:${port}`;

function probe({
  hostname,
  recordType,
  server = nameserver,
  timeout = 5000,
  rules,
}: {
  hostname: string;
  recordType: "A" | "AAAA" | "CNAME" | "MX" | "TXT" | "NS";
  server?: string;
  timeout?: number;
  rules?: unknown;
}) {
  return runProbe({
    strategy,
    strategyConfig: { nameserver: server, timeout },
    collector,
    collectorConfig: { hostname, recordType },
    rules,
  });
}

describeItService("dns", "DNS strategy + lookup collector (CoreDNS)", () => {
  it("CoreDNS answers (readiness)", async () => {
    // CoreDNS's container healthcheck only proves the process runs.
    await waitFor({
      check: async () => {
        const outcome = await probe({ hostname: records.a.name, recordType: "A" });
        return outcome.transportFailure === undefined;
      },
      timeoutMs: 15_000,
      intervalMs: 250,
      description: "CoreDNS to answer the first query",
    });
  });

  it("A record: resolved values, count and assertions", async () => {
    const outcome = await probe({
      hostname: records.a.name,
      recordType: "A",
      rules: [
        { field: "values", operator: "includes", value: records.a.addresses[0] },
        { field: "recordCount", operator: "equals", value: 1 },
      ],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.values).toEqual(records.a.addresses);
    expect(outcome.result?.resolutionTimeMs).toBeGreaterThanOrEqual(0);
    expect(outcome.verdict).toBe("healthy");
  });

  it("AAAA record", async () => {
    const outcome = await probe({ hostname: records.aaaa.name, recordType: "AAAA" });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.values.map((value) => value.toLowerCase())).toEqual(
      records.aaaa.addresses.map((address) => address.toLowerCase()),
    );
  });

  it("CNAME record", async () => {
    const outcome = await probe({ hostname: records.cname.name, recordType: "CNAME" });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.values).toEqual([records.cname.target]);
  });

  it("MX records are 'priority exchange' strings", async () => {
    const outcome = await probe({ hostname: records.mx.name, recordType: "MX" });
    expect(outcome.transportFailure).toBeUndefined();
    const expected = records.mx.exchanges.map(
      ({ priority, exchange }) => `${priority} ${exchange.replace(/\.$/, "")}`,
    );
    const actual = (outcome.result?.values ?? []).map((value) => value.replace(/\.$/, ""));
    expect([...actual].sort()).toEqual([...expected].sort());
    expect(outcome.result?.recordCount).toBe(expected.length);
  });

  it("TXT record: chunks are joined", async () => {
    const outcome = await probe({ hostname: records.txt.name, recordType: "TXT" });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.values).toEqual([records.txt.value]);
  });

  it("NS lookup on the zone apex completes without a transport failure", async () => {
    const outcome = await probe({ hostname: itServices.dns.zone, recordType: "NS" });
    // The fixture zone may or may not define NS; either way the answer is a
    // completed probe, never a transport failure.
    expect(outcome.transportFailure).toBeUndefined();
  });

  it("NXDOMAIN is a completed probe: empty values, no error, assertable", async () => {
    const outcome = await probe({
      hostname: records.missing,
      recordType: "A",
      rules: [{ field: "recordCount", operator: "equals", value: 0 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.values).toEqual([]);
    expect(outcome.result?.recordCount).toBe(0);
    expect(outcome.verdict).toBe("healthy");
  });

  it("an existing name with no record of the asked type (NODATA) is a completed probe", async () => {
    const outcome = await probe({ hostname: records.a.name, recordType: "MX" });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.recordCount).toBe(0);
  });

  it("an unreachable resolver is a transport failure (connection refused / timeout)", async () => {
    const outcome = await probe({
      hostname: records.a.name,
      recordType: "A",
      server: `127.0.0.1:${await freePort()}`,
      timeout: 1500,
    });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.verdict).toBe("unhealthy");
  });
});
