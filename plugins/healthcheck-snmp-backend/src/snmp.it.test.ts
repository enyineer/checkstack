import { expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { SnmpCollector, snmpResultContract } from "./snmp-collector";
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
