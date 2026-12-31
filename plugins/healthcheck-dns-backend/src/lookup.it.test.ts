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
import { startStubDnsServer } from "./stub-dns-server";
import type { DnsRecordType } from "./transport-client";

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
  checkDnssec,
}: {
  hostname: string;
  recordType: DnsRecordType;
  server?: string;
  timeout?: number;
  rules?: unknown;
  checkDnssec?: boolean;
}) {
  return runProbe({
    strategy,
    strategyConfig: { nameserver: server, timeout },
    collector,
    collectorConfig: { hostname, recordType, ...(checkDnssec ? { checkDnssec } : {}) },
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

  it("SOA: one value with primary, contact, serial and timers", async () => {
    const outcome = await probe({
      hostname: itServices.dns.zone,
      recordType: "SOA",
      rules: [{ field: "recordCount", operator: "equals", value: 1 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.values).toEqual([
      "ns1.it.test hostmaster.it.test 2024010101 3600 600 86400 60",
    ]);
    expect(outcome.verdict).toBe("healthy");
  });

  it("SRV: priority, weight, port and target", async () => {
    const outcome = await probe({ hostname: "_sip._tcp.it.test", recordType: "SRV" });
    expect(outcome.transportFailure).toBeUndefined();
    expect([...(outcome.result?.values ?? [])].sort()).toEqual([
      "10 60 5060 sip.it.test",
      "20 40 5061 sip2.it.test",
    ]);
  });

  it("CAA: flags, tag and quoted value", async () => {
    const outcome = await probe({
      hostname: itServices.dns.zone,
      recordType: "CAA",
      rules: [{ field: "values", operator: "includes", value: '0 issue "letsencrypt.org"' }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect([...(outcome.result?.values ?? [])].sort()).toEqual([
      '0 iodef "mailto:security@it.test"',
      '0 issue "letsencrypt.org"',
    ]);
    expect(outcome.verdict).toBe("healthy");
  });

  it("PTR resolves a record by name", async () => {
    const outcome = await probe({ hostname: "ptr.it.test", recordType: "PTR" });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.values.map((value) => value.replace(/\.$/, ""))).toEqual([
      "host.it.test",
    ]);
  });

  it("CAA on a name without CAA is a completed probe (empty), not an error", async () => {
    const outcome = await probe({ hostname: records.a.name, recordType: "CAA" });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.recordCount).toBe(0);
  });

  it("DNSSEC: a resolver that does not validate (CoreDNS) reports dnssecValidated=false, not an error", async () => {
    const outcome = await probe({
      hostname: records.a.name,
      recordType: "A",
      checkDnssec: true,
      rules: [{ field: "dnssecValidated", operator: "isFalse" }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.dnssecValidated).toBe(false);
    expect(outcome.verdict).toBe("healthy");
  });

  it("DNSSEC: a resolver that sets the AD flag reports dnssecValidated=true", async () => {
    const stub = await startStubDnsServer({ authenticatedData: true, answers: { "secure.example.test": ["192.0.2.7"] } });
    try {
      const outcome = await probe({
        hostname: "secure.example.test",
        recordType: "A",
        server: `127.0.0.1:${stub.port}`,
        checkDnssec: true,
        rules: [{ field: "dnssecValidated", operator: "isTrue" }],
      });
      expect(outcome.transportFailure).toBeUndefined();
      expect(outcome.result?.dnssecValidated).toBe(true);
      expect(outcome.verdict).toBe("healthy");
      // The stub saw the DO bit and the query-side AD bit the probe must send.
      expect(stub.lastQuery()?.dnssecOk).toBe(true);
    } finally {
      await stub.close();
    }
  });
});
