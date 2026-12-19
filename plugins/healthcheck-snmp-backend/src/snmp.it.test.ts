import { expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { describeItService, freePort, itServices, runProbe } from "@checkstack/test-utils-backend";
import { SnmpCollector, snmpResultContract } from "./snmp-collector";
import { SnmpMultiCollector, SnmpWalkCollector } from "./snmp-table-collectors";
import { SnmpInterfacesCollector } from "./snmp-interfaces-collector";
import { SnmpHealthCheckStrategy } from "./strategy";

// Real Net-SNMP agent (v2c community `public`, v3 user itv3 authPriv SHA/AES)
// driven through the REAL strategy (net-snmp session) and the REAL collector.
//
// Contract decisions (see transport-client.ts / healthcheck-collectors.md):
// - Any varbind the agent returns - a string, a number, noSuchObject /
//   noSuchInstance - is a COMPLETED response: assertable metrics, no `error`.
// - Wrong community, wrong v3 key and an unreachable agent never get an answer:
//   the transport client sets `error` (valueType "error"); createClient itself
//   succeeds because UDP sessions are connectionless.

const { host, port, community, sysDescr, v3 } = itServices.snmp;
const SYS_DESCR = "1.3.6.1.2.1.1.1.0";
const SYS_UPTIME = "1.3.6.1.2.1.1.3.0";

const v2cConfig = { host, port, version: "2c", community, timeout: 2000 };
const v3Config = {
  host,
  port,
  version: "3",
  v3Username: v3.user,
  v3SecurityLevel: "authPriv",
  v3AuthProtocol: v3.authProtocol,
  v3AuthKey: v3.authKey,
  v3PrivProtocol: v3.privProtocol,
  v3PrivKey: v3.privKey,
  timeout: 2000,
};

async function get({ oid, config }: { oid: string; config: Record<string, unknown> }) {
  const connected = await new SnmpHealthCheckStrategy().createClient({ config: config });
  try {
    return await new SnmpCollector().execute({
      config: { oid },
      client: connected.client,
      pluginId: "healthcheck-snmp",
    });
  } finally {
    connected.close();
  }
}

function verdictOf({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

describeItService("snmp", "snmp strategy + collector", () => {
  it("v2c GET sysDescr returns the text value and OctetString type", async () => {
    const out = await get({ oid: SYS_DESCR, config: v2cConfig });
    expect(out.error).toBeUndefined();
    expect(out.result.valueType).toBe("OctetString");
    expect(out.result.valueString).toBe(sysDescr);
    expect(out.result.value).toBeUndefined();
    expect(
      verdictOf({
        rules: [{ field: "valueString", operator: "equals", value: sysDescr }],
        result: out.result,
      }),
    ).toBe("healthy");
  });

  it("v2c GET sysUpTime returns a numeric TimeTicks value", async () => {
    const out = await get({ oid: SYS_UPTIME, config: v2cConfig });
    expect(out.error).toBeUndefined();
    expect(out.result.valueType).toBe("TimeTicks");
    expect(out.result.value).toBeGreaterThan(0);
    expect(
      verdictOf({
        rules: [{ field: "value", operator: "greaterThan", value: 0 }],
        result: out.result,
      }),
    ).toBe("healthy");
  });

  it("the result contract's assertable fields are present (error aside)", async () => {
    const out = await get({ oid: SYS_DESCR, config: v2cConfig });
    for (const field of Object.keys(snmpResultContract.assertable)) {
      if (field === "error" || field === "value") continue;
      expect(out.result).toHaveProperty(field);
    }
  });

  it("v3 authPriv (SHA + AES) GET sysDescr returns the value", async () => {
    const out = await get({ oid: SYS_DESCR, config: v3Config });
    expect(out.error).toBeUndefined();
    expect(out.result.valueString).toBe(sysDescr);
  });

  it("an unknown OID is a COMPLETED probe: no error, the exception type is exposed", async () => {
    const out = await get({ oid: "1.3.6.1.4.1.99999.1.0", config: v2cConfig });
    expect(out.error).toBeUndefined();
    expect(["noSuchObject", "noSuchInstance"]).toContain(out.result.valueType);
    expect(
      verdictOf({
        rules: [{ field: "valueType", operator: "equals", value: out.result.valueType }],
        result: out.result,
      }),
    ).toBe("healthy");
    expect(
      verdictOf({
        rules: [{ field: "valueType", operator: "equals", value: "OctetString" }],
        result: out.result,
      }),
    ).not.toBe("healthy");
  });

  it("a wrong v2c community gets no answer: error set, valueType 'error'", async () => {
    const started = Date.now();
    const out = await get({
      oid: SYS_DESCR,
      config: { ...v2cConfig, community: "not-the-community", timeout: 1000 },
    });
    expect(out.error).toBeDefined();
    expect(out.result.valueType).toBe("error");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("a wrong v3 authentication key is a transport failure", async () => {
    const out = await get({
      oid: SYS_DESCR,
      config: { ...v3Config, v3AuthKey: "wrong-auth-key-123", timeout: 1500 },
    });
    expect(out.error).toBeDefined();
    expect(out.result.valueType).toBe("error");
  });

  it("a wrong v3 privacy key is a transport failure", async () => {
    const out = await get({
      oid: SYS_DESCR,
      config: { ...v3Config, v3PrivKey: "wrong-priv-key-123", timeout: 1500 },
    });
    expect(out.error).toBeDefined();
    expect(out.result.valueType).toBe("error");
  });

  it("an unknown v3 user is a transport failure", async () => {
    const out = await get({
      oid: SYS_DESCR,
      config: { ...v3Config, v3Username: "no-such-user", timeout: 1500 },
    });
    expect(out.error).toBeDefined();
  });

  it("an agent that is not listening times out with an error", async () => {
    const closedPort = await freePort();
    const started = Date.now();
    const out = await get({
      oid: SYS_DESCR,
      config: { ...v2cConfig, port: closedPort, timeout: 1000 },
    });
    expect(out.error).toBeDefined();
    expect(out.result.valueType).toBe("error");
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

// -- multi-OID, walk and interfaces ------------------------------------------

const strategy = new SnmpHealthCheckStrategy();

function probeMulti({ config, collectorConfig, rules }: { config: Record<string, unknown>; collectorConfig: unknown; rules?: unknown }) {
  return runProbe({ strategy, strategyConfig: config, collector: new SnmpMultiCollector(), collectorConfig, rules });
}
function probeWalk({ config, collectorConfig, rules }: { config: Record<string, unknown>; collectorConfig: unknown; rules?: unknown }) {
  return runProbe({ strategy, strategyConfig: config, collector: new SnmpWalkCollector(), collectorConfig, rules });
}
function probeInterfaces({ config, collectorConfig, rules }: { config: Record<string, unknown>; collectorConfig: unknown; rules?: unknown }) {
  return runProbe({ strategy, strategyConfig: config, collector: new SnmpInterfacesCollector(), collectorConfig, rules });
}

describeItService("snmp", "snmp multi-OID, walk and interfaces collectors", () => {
  it("multi-OID GET returns every OID, with a summary and per-OID entries", async () => {
    const outcome = await probeMulti({
      config: v2cConfig,
      collectorConfig: { oids: [SYS_DESCR, SYS_UPTIME, "1.3.6.1.2.1.1.5.0", "1.3.6.1.2.1.99.99.0"] },
      // Assert on ONE OID of the answer with a JSONPath over the OID map.
      rules: [
        { field: "entries", jsonPath: `$['${SYS_DESCR}'].text`, operator: "equals", value: sysDescr },
        { field: "missingCount", operator: "equals", value: 1 },
      ],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.verdict).toBe("healthy");
    const out = { result: outcome.result! };
    expect(out.result.entryCount).toBe(4);
    // The last OID does not exist: an answered noSuch* is a metric.
    expect(out.result.missingCount).toBe(1);
    const entries = JSON.parse(out.result.entries) as Record<string, { type: string; text: string; value?: number }>;
    expect(entries[SYS_DESCR]?.text).toBe(sysDescr);
    expect(entries[SYS_UPTIME]?.type).toBe("TimeTicks");
    expect(entries[SYS_UPTIME]?.value).toBeGreaterThan(0);
    expect(out.result.numericCount).toBe(1);
  });

  it("walk of the system group returns its rows, capped when asked", async () => {
    const all = await probeWalk({
      config: v2cConfig,
      collectorConfig: { oid: "1.3.6.1.2.1.1", maxEntries: 100 },
    });
    expect(all.transportFailure).toBeUndefined();
    expect(all.result?.entryCount).toBeGreaterThanOrEqual(5);
    expect(all.result?.truncated).toBe(false);

    const capped = await probeWalk({
      config: v2cConfig,
      collectorConfig: { oid: "1.3.6.1.2.1.1", maxEntries: 2 },
      rules: [{ field: "truncated", operator: "isFalse" }],
    });
    expect(capped.result?.entryCount).toBe(2);
    expect(capped.result?.truncated).toBe(true);
    // A capped walk is an answer; the rule on it, not the probe, fails.
    expect(capped.transportFailure).toBeUndefined();
    expect(capped.verdict).not.toBe("healthy");
  });

  it("walk of an empty subtree is a completed probe with zero rows", async () => {
    const out = await probeWalk({
      config: v2cConfig,
      collectorConfig: { oid: "1.3.6.1.4.1.99999", maxEntries: 10 },
    });
    expect(out.transportFailure).toBeUndefined();
    expect(out.result?.entryCount).toBe(0);
  });

  it("v1 walks with GETNEXT as well", async () => {
    const out = await probeWalk({
      config: { ...v2cConfig, version: "1" },
      collectorConfig: { oid: "1.3.6.1.2.1.1", maxEntries: 100 },
    });
    expect(out.transportFailure).toBeUndefined();
    expect(out.result?.entryCount).toBeGreaterThanOrEqual(5);
  });

  it("v3 walk works over authPriv", async () => {
    const out = await probeWalk({
      config: v3Config,
      collectorConfig: { oid: "1.3.6.1.2.1.1", maxEntries: 100 },
    });
    expect(out.transportFailure).toBeUndefined();
    expect(out.result?.entryCount).toBeGreaterThanOrEqual(5);
  });

  it("interfaces preset lists the agent's interfaces with status, counters and rates", async () => {
    const out = await probeInterfaces({
      config: v2cConfig,
      collectorConfig: { sampleMs: 1000 },
      rules: [
        { field: "interfaceCount", operator: "greaterThanOrEqual", value: 1 },
        { field: "interfaceDetails", jsonPath: "$.lo.inBitsPerSecond", operator: "greaterThanOrEqual", value: 0 },
        { field: "interfaceDetails", jsonPath: "$.lo.operStatus", operator: "equals", value: "up" },
      ],
    });
    expect(out.transportFailure).toBeUndefined();
    expect(out.verdict).toBe("healthy");
    // The container also has tunnel interfaces that are down: a down
    // interface is a counted metric, never a failed probe.
    const filtered = await probeInterfaces({
      config: v2cConfig,
      collectorConfig: { sampleMs: 0, interfaces: ["lo"] },
      rules: [{ field: "downCount", operator: "equals", value: 0 }],
    });
    expect(filtered.verdict).toBe("healthy");
    const result = out.result!;
    expect(result.interfaceCount).toBeGreaterThanOrEqual(1);
    const details = JSON.parse(result.interfaceDetails) as Record<
      string,
      { operStatus: string; inOctets?: string; inBitsPerSecond?: number }
    >;
    const names = Object.keys(details);
    expect(names).toContain("lo");
    expect(details["lo"]?.operStatus).toBe("up");
    expect(details["lo"]?.inOctets).toBeDefined();
    expect(typeof details["lo"]?.inBitsPerSecond).toBe("number");
    expect(result.totalInBitsPerSecond).toBeGreaterThanOrEqual(0);
  }, 20_000);

  it("interfaces can be limited to named interfaces", async () => {
    const out = await probeInterfaces({
      config: v2cConfig,
      collectorConfig: { sampleMs: 0, interfaces: ["lo"] },
    });
    expect(out.result?.interfaceCount).toBe(1);
  });

  it("an unreachable agent is a transport failure for the table collectors", async () => {
    const out = await probeWalk({
      config: { ...v2cConfig, port: await freePort(), timeout: 500 },
      collectorConfig: { oid: "1.3.6.1.2.1.1", maxEntries: 10 },
    });
    expect(out.transportFailure).toBeTruthy();
  });
});
