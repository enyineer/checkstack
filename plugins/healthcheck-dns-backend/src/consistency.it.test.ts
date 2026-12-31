import { expect, it } from "bun:test";
import {
  describeItService,
  itServices,
  runProbe,
  waitFor,
} from "@checkstack/test-utils-backend";
import { ConsistencyCollector } from "./consistency-collector";
import { DnsHealthCheckStrategy } from "./strategy";
import type { DnsNameserverAnswer } from "./transport-client";

// TWO REAL CoreDNS instances serve the same zone; the second one has drifted
// (different SOA serial, different `drift.it.test` A). The raw wire client
// asks each directly with recursion off.

const strategy = new DnsHealthCheckStrategy();
const collector = new ConsistencyCollector();
const primary = `${itServices.dns.host}:${itServices.dns.port}`;
const drifted = `${itServices.dnsDrift.host}:${itServices.dnsDrift.port}`;

function probe({
  hostname,
  recordType,
  nameservers,
  rules,
}: {
  hostname: string;
  recordType: "A" | "SOA";
  nameservers?: string[];
  rules?: unknown;
}) {
  return runProbe({
    strategy,
    strategyConfig: { timeout: 3000 },
    collector,
    collectorConfig: { hostname, recordType, ...(nameservers ? { nameservers } : {}) },
    rules,
  });
}

describeItService("dnsDrift", "DNS consistency collector (two CoreDNS servers)", () => {
  it("both servers answer (readiness)", async () => {
    await waitFor({
      check: async () => {
        const outcome = await probe({
          hostname: "host.it.test",
          recordType: "A",
          nameservers: [primary, drifted],
        });
        return outcome.transportFailure === undefined;
      },
      timeoutMs: 15_000,
      intervalMs: 250,
      description: "both CoreDNS instances to answer",
    });
  });

  it("a record both servers serve identically is consistent", async () => {
    const outcome = await probe({
      hostname: itServices.dns.records.a.name,
      recordType: "A",
      nameservers: [primary, drifted],
      rules: [{ field: "consistent", operator: "isTrue" }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.consistent).toBe(true);
    expect(outcome.result?.distinctAnswers).toBe(1);
    expect(outcome.result?.nameserverCount).toBe(2);
    expect(outcome.result?.answeredCount).toBe(2);
    expect(outcome.verdict).toBe("healthy");
  });

  it("a drifted record: consistent=false, two distinct answers, per-nameserver values", async () => {
    const outcome = await probe({
      hostname: "drift.it.test",
      recordType: "A",
      nameservers: [primary, drifted],
      rules: [{ field: "consistent", operator: "isTrue" }],
    });
    // A diverging zone is an ANSWER: the probe completed, the assertion fails.
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.consistent).toBe(false);
    expect(outcome.result?.distinctAnswers).toBe(2);
    expect(outcome.verdict).not.toBe("healthy");
    const detail = JSON.parse(outcome.result?.perNameserver ?? "[]") as DnsNameserverAnswer[];
    expect(detail.map((entry) => entry.values)).toEqual([["10.99.0.40"], ["10.99.0.41"]]);
    expect(detail.every((entry) => entry.authoritative === true)).toBe(true);
  });

  it("a stuck zone transfer shows as a different SOA serial", async () => {
    const outcome = await probe({
      hostname: "it.test",
      recordType: "SOA",
      nameservers: [primary, drifted],
    });
    expect(outcome.result?.consistent).toBe(false);
    const detail = JSON.parse(outcome.result?.perNameserver ?? "[]") as DnsNameserverAnswer[];
    expect(detail[0]?.values[0]).toContain("2024010101");
    expect(detail[1]?.values[0]).toContain("2024010102");
  });

  it("an unreachable nameserver is counted, the rest still compare", async () => {
    const outcome = await probe({
      hostname: itServices.dns.records.a.name,
      recordType: "A",
      nameservers: [primary, "127.0.0.1:1"],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.unreachableCount).toBe(1);
    expect(outcome.result?.answeredCount).toBe(1);
    expect(outcome.result?.consistent).toBe(true);
  });

  it("no nameserver answering is a transport failure", async () => {
    const outcome = await probe({
      hostname: itServices.dns.records.a.name,
      recordType: "A",
      nameservers: ["127.0.0.1:1"],
    });
    expect(outcome.transportFailure).toMatch(/No authoritative nameserver/);
    expect(outcome.verdict).toBe("unhealthy");
  });

  it("discovery finds the zone and its NS from the resolver (no explicit list)", async () => {
    // The fixture's only NS, ns1.it.test, points at 10.99.0.53. Whether that
    // address answers depends on the machine's routing, so both outcomes are
    // valid; what must hold is that discovery found the zone and that server.
    const outcome = await runProbe({
      strategy: new DnsHealthCheckStrategy(),
      strategyConfig: { nameserver: primary, timeout: 1500 },
      collector,
      collectorConfig: { hostname: "host.it.test", recordType: "A" },
    });
    if (outcome.transportFailure === undefined) {
      expect(outcome.result?.zone).toBe("it.test");
      const detail = JSON.parse(outcome.result?.perNameserver ?? "[]") as DnsNameserverAnswer[];
      expect(detail.map((entry) => entry.nameserver)).toEqual(["ns1.it.test"]);
    } else {
      expect(outcome.transportFailure).toMatch(/No authoritative nameserver of it\.test/);
      expect(outcome.transportFailure).toContain("ns1.it.test");
    }
  }, 15_000);
});
