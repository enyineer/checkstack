import { describe, expect, it, mock } from "bun:test";
import {
  SnmpMultiCollector,
  SnmpWalkCollector,
} from "./snmp-table-collectors";
import {
  buildEntries,
  countMissing,
  summarizeNumeric,
} from "./snmp-table";
import { createSnmpSession, type RawSnmpSession } from "./snmp-session";
import { snmpConfigSchema } from "./schemas";
import { SnmpType } from "./snmp-varbind";
import type {
  SnmpResult,
  SnmpTransportClient,
  SnmpVarbindResult,
} from "./transport-client";

const varbinds: SnmpVarbindResult[] = [
  { oid: "1.3.6.1.2.1.2.2.1.8.1", valueType: "Integer", value: 1, valueString: "1" },
  { oid: "1.3.6.1.2.1.2.2.1.8.2", valueType: "Integer", value: 2, valueString: "2" },
  { oid: "1.3.6.1.2.1.2.2.1.8.3", valueType: "noSuchInstance", valueString: "noSuchInstance" },
  { oid: "1.3.6.1.2.1.1.1.0", valueType: "OctetString", valueString: "agent" },
];

describe("table helpers", () => {
  it("keys entries by OID with type, numeric value and text", () => {
    const entries = buildEntries({ varbinds });
    expect(entries["1.3.6.1.2.1.2.2.1.8.2"]).toEqual({ type: "Integer", value: 2, text: "2" });
    expect(entries["1.3.6.1.2.1.1.1.0"]).toEqual({ type: "OctetString", text: "agent" });
  });

  it("summarizes only the numeric rows and counts exception varbinds", () => {
    expect(summarizeNumeric({ varbinds })).toEqual({
      numericCount: 2,
      sum: 3,
      min: 1,
      max: 2,
      avg: 1.5,
    });
    expect(summarizeNumeric({ varbinds: [] })).toEqual({ numericCount: 0 });
    expect(countMissing({ varbinds })).toBe(1);
  });
});

function clientReturning(response: SnmpResult): SnmpTransportClient {
  return { exec: mock(() => Promise.resolve(response)) };
}

describe("SnmpMultiCollector", () => {
  it("requests all OIDs and exposes the counts, summary and entries", async () => {
    const client = clientReturning({ valueType: "Multiple", responseTimeMs: 4, varbinds });
    const outcome = await new SnmpMultiCollector().execute({
      config: { oids: ["1.3.6.1.2.1.2.2.1.8.1", "1.3.6.1.2.1.2.2.1.8.2"] },
      client,
      pluginId: "healthcheck-snmp",
    });
    expect(client.exec).toHaveBeenCalledWith({
      operation: "getMany",
      oids: ["1.3.6.1.2.1.2.2.1.8.1", "1.3.6.1.2.1.2.2.1.8.2"],
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.entryCount).toBe(4);
    expect(outcome.result.missingCount).toBe(1);
    expect(outcome.result.sum).toBe(3);
  });

  it("an exception varbind is a metric, not an error", async () => {
    const outcome = await new SnmpMultiCollector().execute({
      config: { oids: ["1.3.6.1.2.1.99.0"] },
      client: clientReturning({
        valueType: "Multiple",
        responseTimeMs: 1,
        varbinds: [{ oid: "1.3.6.1.2.1.99.0", valueType: "noSuchObject", valueString: "noSuchObject" }],
      }),
      pluginId: "healthcheck-snmp",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.missingCount).toBe(1);
  });

  it("a transport error is forwarded as the collector error", async () => {
    const outcome = await new SnmpMultiCollector().execute({
      config: { oids: ["1.3.6.1.2.1.1.1.0"] },
      client: clientReturning({ valueType: "error", responseTimeMs: 2000, error: "Request timed out" }),
      pluginId: "healthcheck-snmp",
    });
    expect(outcome.error).toBe("Request timed out");
  });

  it("an empty rendered OID never reaches the agent", async () => {
    const client = clientReturning({ valueType: "Multiple", responseTimeMs: 0, varbinds: [] });
    const outcome = await new SnmpMultiCollector().execute({
      config: { oids: ["  "] },
      client,
      pluginId: "healthcheck-snmp",
    });
    expect(outcome.error).toContain("Rendered OID is empty");
    expect(client.exec).not.toHaveBeenCalled();
  });
});

describe("SnmpWalkCollector", () => {
  it("passes the cap through and reports a capped walk", async () => {
    const client = clientReturning({
      valueType: "Walk",
      responseTimeMs: 3,
      varbinds: varbinds.slice(0, 2),
      truncated: true,
    });
    const outcome = await new SnmpWalkCollector().execute({
      config: { oid: "1.3.6.1.2.1.2.2.1.8", maxEntries: 2 },
      client,
      pluginId: "healthcheck-snmp",
    });
    expect(client.exec).toHaveBeenCalledWith({
      operation: "walk",
      oid: "1.3.6.1.2.1.2.2.1.8",
      maxEntries: 2,
    });
    expect(outcome.result.truncated).toBe(true);
    expect(outcome.result.entryCount).toBe(2);
    expect(outcome.error).toBeUndefined();
  });

  it("an empty subtree is a completed probe with zero rows", async () => {
    const outcome = await new SnmpWalkCollector().execute({
      config: { oid: "1.3.6.1.4.1.99999", maxEntries: 10 },
      client: clientReturning({ valueType: "Walk", responseTimeMs: 1, varbinds: [], truncated: false }),
      pluginId: "healthcheck-snmp",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.entryCount).toBe(0);
    expect(outcome.result.truncated).toBe(false);
  });
});

describe("session getMany / walk", () => {
  const config = snmpConfigSchema.parse({ host: "127.0.0.1" });

  it("splits a long OID list into several requests", async () => {
    const get = mock(
      (
        oids: string[],
        callback: (error: Error | null, varbinds: { oid: string; type: number; value: number }[]) => void,
      ) => callback(null, oids.map((oid) => ({ oid, type: SnmpType.Integer, value: 1 }))),
    );
    const raw: RawSnmpSession = {
      get,
      subtree: () => {},
      on: () => {},
      removeListener: () => {},
      close: () => {},
    };
    const session = createSnmpSession({ config, rawSessionFactory: () => raw });
    const oids = Array.from({ length: 25 }, (_, index) => `1.3.6.1.2.1.1.${index}.0`);
    const result = await session.getMany(oids);
    expect(result).toHaveLength(25);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("stops a walk after maxEntries and flags it truncated", async () => {
    let fed = 0;
    const raw: RawSnmpSession = {
      get: () => {},
      subtree: (_oid, _rep, feed, done) => {
        const batch = Array.from({ length: 5 }, (_, index) => ({
          oid: `1.3.6.1.2.1.2.2.1.8.${index + 1}`,
          type: SnmpType.Integer,
          value: 1,
        }));
        const stop = feed(batch);
        fed += 1;
        // net-snmp ends the walk after the feed returns true.
        done(null);
        void stop;
      },
      on: () => {},
      removeListener: () => {},
      close: () => {},
    };
    const session = createSnmpSession({ config, rawSessionFactory: () => raw });
    const capped = await session.walk({ oid: "1.3.6.1.2.1.2.2.1.8", maxEntries: 3 });
    expect(capped.varbinds).toHaveLength(3);
    expect(capped.truncated).toBe(true);
    const whole = await session.walk({ oid: "1.3.6.1.2.1.2.2.1.8", maxEntries: 5 });
    expect(whole.varbinds).toHaveLength(5);
    expect(whole.truncated).toBe(false);
    expect(fed).toBe(2);
  });

  it("a walk transport error rejects", async () => {
    const raw: RawSnmpSession = {
      get: () => {},
      subtree: (_oid, _rep, _feed, done) => done(new Error("Request timed out")),
      on: () => {},
      removeListener: () => {},
      close: () => {},
    };
    const session = createSnmpSession({ config, rawSessionFactory: () => raw });
    await expect(session.walk({ oid: "1.3", maxEntries: 5 })).rejects.toThrow("Request timed out");
  });
});
