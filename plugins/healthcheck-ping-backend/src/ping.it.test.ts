import { describe, expect, it } from "bun:test";
import { describeItInProcess, runProbe } from "@checkstack/test-utils-backend";
import { PingCollector } from "./ping-collector";
import { PingHealthCheckStrategy } from "./strategy";

// The REAL system `ping` binary (the strategy shells out to it), on macOS and
// Linux. ICMP echo to loopback needs no privileges with the stock `ping`.
// 192.0.2.1 is TEST-NET-1 (RFC 5737): reserved, never answers.

const strategy = new PingHealthCheckStrategy();
const collector = new PingCollector();

function probe({
  host,
  count = 1,
  timeout = 2000,
  rules,
}: {
  host: string;
  count?: number;
  timeout?: number;
  rules?: unknown;
}) {
  return runProbe({
    strategy,
    strategyConfig: { timeout },
    collector,
    collectorConfig: { host, count, timeout },
    rules,
  });
}

describeItInProcess("Ping strategy + ping collector (system ping)", () => {
  it("loopback replies: packets, 0% loss and latency are assertable", async () => {
    const outcome = await probe({
      host: "127.0.0.1",
      rules: [
        { field: "packetLoss", operator: "equals", value: 0 },
        { field: "packetsReceived", operator: "equals", value: 1 },
        { field: "avgLatency", operator: "lessThan", value: 1000 },
      ],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.packetsSent).toBe(1);
    expect(outcome.result?.packetsReceived).toBe(1);
    expect(outcome.result?.packetLoss).toBe(0);
    expect(outcome.result?.avgLatency).toBeGreaterThanOrEqual(0);
    expect(outcome.result?.minLatency).toBeLessThanOrEqual(outcome.result?.maxLatency ?? 0);
    expect(outcome.verdict).toBe("healthy");
  });

  it("multiple packets are all counted", async () => {
    const outcome = await probe({ host: "127.0.0.1", count: 2, timeout: 4000 });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.packetsSent).toBe(2);
    expect(outcome.result?.packetsReceived).toBe(2);
  }, 15_000);

  it("an unroutable address (TEST-NET-1) is 100% loss reported as an unreachable host", async () => {
    const outcome = await probe({ host: "192.0.2.1", timeout: 1000 });
    expect(outcome.transportFailure).toMatch(/unreachable|packet loss/i);
    expect(outcome.result?.packetLoss).toBe(100);
    expect(outcome.result?.packetsReceived).toBe(0);
    expect(outcome.verdict).toBe("unhealthy");
  }, 15_000);

  it("a host that does not resolve is a transport failure", async () => {
    const outcome = await probe({ host: "does-not-exist.invalid", timeout: 1000 });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.result?.packetsReceived).toBe(0);
    expect(outcome.verdict).toBe("unhealthy");
  }, 15_000);

  it("a host that looks like an option is refused before any ping is spawned", async () => {
    const outcome = await probe({ host: "-f" });
    expect(outcome.transportFailure).toMatch(/must not start with/);
  });

  it("IPv6 loopback replies over IPv6 (literal, auto)", async () => {
    const outcome = await probe({ host: "::1", timeout: 3000 });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.packetsReceived).toBe(1);
    expect(outcome.result?.packetLoss).toBe(0);
    expect(outcome.result?.avgLatency).toBeGreaterThanOrEqual(0);
  }, 15_000);

  it("a forced IPv6 family pings a hostname over IPv6", async () => {
    const outcome = await runProbe({
      strategy,
      strategyConfig: { timeout: 3000 },
      collector,
      collectorConfig: { host: "localhost", count: 1, timeout: 3000, ipVersion: "6" },
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.packetsReceived).toBe(1);
  }, 15_000);
});
