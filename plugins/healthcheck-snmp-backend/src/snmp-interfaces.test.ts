import { describe, expect, it } from "bun:test";
import {
  IF_COLUMNS,
  IFX_COLUMNS,
  bitsPerSecond,
  buildInterfaceEntries,
  counterDelta,
  indexColumn,
  operStatusName,
  pickOctets,
  toCounterReading,
  totalInterfaces,
  uniqueNames,
  type InterfaceSnapshot,
} from "./snmp-interfaces";
import { SnmpInterfacesCollector } from "./snmp-interfaces-collector";
import type {
  SnmpRequest,
  SnmpResult,
  SnmpTransportClient,
  SnmpVarbindResult,
} from "./transport-client";

function vb(
  oid: string,
  value: number | string,
  type = "Integer",
): SnmpVarbindResult {
  return {
    oid,
    valueType: type,
    ...(typeof value === "number" ? { value } : {}),
    valueString: String(value),
  };
}

describe("counter math", () => {
  it("computes a delta and corrects one 32-bit wrap", () => {
    expect(
      counterDelta({
        previous: { value: 100n, bits: 32 },
        current: { value: 250n, bits: 32 },
      }),
    ).toBe(150n);
    expect(
      counterDelta({
        previous: { value: 4_294_967_290n, bits: 32 },
        current: { value: 10n, bits: 32 },
      }),
    ).toBe(16n);
  });

  it("turns octets into bits per second", () => {
    expect(
      bitsPerSecond({
        previous: { value: 1000n, bits: 64 },
        current: { value: 3000n, bits: 64 },
        seconds: 2,
      }),
    ).toBe(8000);
    expect(
      bitsPerSecond({
        previous: { value: 1n, bits: 64 },
        current: { value: 2n, bits: 64 },
        seconds: 0,
      }),
    ).toBe(0);
  });

  it("reads exact 64-bit counters from the lossless string", () => {
    const reading = toCounterReading({
      varbind: vb("1.3.6.1.2.1.31.1.1.1.6.1", "18446744073709551000", "Counter64"),
    });
    expect(reading).toEqual({ value: 18_446_744_073_709_551_000n, bits: 64 });
    expect(toCounterReading({ varbind: undefined })).toBeUndefined();
  });

  it("names oper status codes", () => {
    expect(operStatusName({ code: 1 })).toBe("up");
    expect(operStatusName({ code: 2 })).toBe("down");
    expect(operStatusName({ code: 7 })).toBe("lowerLayerDown");
    expect(operStatusName({ code: 99 })).toBe("99");
    expect(operStatusName({ code: undefined })).toBe("unknown");
  });

  it("disambiguates duplicate interface names by ifIndex", () => {
    const names = uniqueNames({
      names: new Map([
        ["1", "eth0"],
        ["2", "eth0"],
        ["3", "lo"],
      ]),
    });
    expect(names.get("1")).toBe("eth0#1");
    expect(names.get("2")).toBe("eth0#2");
    expect(names.get("3")).toBe("lo");
  });
});

function snapshot({
  inOctets,
  outOctets,
  inErrors = 0,
  outErrors = 0,
  readAt = {},
}: {
  inOctets: number;
  outOctets: number;
  inErrors?: number;
  outErrors?: number;
  readAt?: { in?: number; out?: number; errors?: number };
}): InterfaceSnapshot {
  const column = (oid: string, value: number, at = 0) => ({
    rows: new Map([["1", vb(`${oid}.1`, value, "Counter32")]]),
    readAt: at,
  });
  return {
    names: new Map([["1", "eth0"]]),
    operStatus: new Map([["1", vb(`${IF_COLUMNS.operStatus}.1`, 1)]]),
    inOctets: column(IF_COLUMNS.inOctets, inOctets, readAt.in),
    outOctets: column(IF_COLUMNS.outOctets, outOctets, readAt.out),
    inErrors: column(IF_COLUMNS.inErrors, inErrors, readAt.errors),
    outErrors: column(IF_COLUMNS.outErrors, outErrors, readAt.errors),
  };
}

describe("buildInterfaceEntries", () => {
  it("reports status and counters with one sample", () => {
    const entries = buildInterfaceEntries({
      first: snapshot({ inOctets: 1000, outOctets: 500 }),
    });
    expect(entries["eth0"]).toMatchObject({
      operStatus: "up",
      inOctets: "1000",
      outOctets: "500",
    });
    expect(entries["eth0"]?.inBitsPerSecond).toBeUndefined();
  });

  it("derives each rate from the time between the reads of its own column", () => {
    const entries = buildInterfaceEntries({
      first: snapshot({ inOctets: 1000, outOctets: 0, inErrors: 1, outErrors: 0 }),
      second: snapshot({
        inOctets: 3000,
        outOctets: 1000,
        inErrors: 5,
        outErrors: 2,
        readAt: { in: 2000, out: 4000, errors: 2000 },
      }),
    });
    expect(entries["eth0"]?.inBitsPerSecond).toBe(8000);
    expect(entries["eth0"]?.outBitsPerSecond).toBe(2000);
    expect(entries["eth0"]?.errorsPerSecond).toBe(3);
    const totals = totalInterfaces({ entries });
    expect(totals).toMatchObject({
      interfaceCount: 1,
      upCount: 1,
      downCount: 0,
      totalInBitsPerSecond: 8000,
      busiestOutBitsPerSecond: 2000,
      errorsPerSecond: 3,
    });
  });

  it("filters to the named interfaces, case-insensitively", () => {
    const first = snapshot({ inOctets: 1, outOctets: 1 });
    first.names.set("2", "lo");
    expect(
      Object.keys(buildInterfaceEntries({ first, only: ["ETH0"] })),
    ).toEqual(["eth0"]);
  });

  it("prefers 64-bit octet counters when the device has them", () => {
    const hc = { rows: new Map([["1", vb("x.1", "5", "Counter64")]]), readAt: 0 };
    const legacy = { rows: new Map([["1", vb("y.1", 5, "Counter32")]]), readAt: 0 };
    expect(pickOctets({ hc, legacy })).toBe(hc);
    expect(pickOctets({ hc: { rows: new Map(), readAt: 0 }, legacy })).toBe(legacy);
  });

  it("indexColumn keys a column's rows by ifIndex", () => {
    const rows = indexColumn({
      varbinds: [vb(`${IF_COLUMNS.operStatus}.7`, 1), vb(`${IF_COLUMNS.descr}.7`, "x", "OctetString")],
      column: IF_COLUMNS.operStatus,
    });
    expect([...rows.keys()]).toEqual(["7"]);
  });
});

/** A fake agent: serves fixed column walks; counters advance between reads. */
function fakeAgent({ down = false }: { down?: boolean } = {}): SnmpTransportClient {
  let reads = 0;
  return {
    exec: async (request: SnmpRequest): Promise<SnmpResult> => {
      if (request.operation !== "walk") throw new Error("only walks expected");
      const rows = (column: string, values: Array<number | string>, type = "Integer") =>
        values.map((value, index) => vb(`${column}.${index + 1}`, value, type));
      switch (request.oid) {
        case IF_COLUMNS.descr: {
          return { valueType: "Walk", responseTimeMs: 1, varbinds: rows(request.oid, ["eth0", "eth1"], "OctetString") };
        }
        case IFX_COLUMNS.name: {
          return { valueType: "Walk", responseTimeMs: 1, varbinds: [] };
        }
        case IF_COLUMNS.operStatus: {
          return { valueType: "Walk", responseTimeMs: 1, varbinds: rows(request.oid, [1, down ? 2 : 1]) };
        }
        case IF_COLUMNS.inOctets: {
          reads += 1;
          return { valueType: "Walk", responseTimeMs: 1, varbinds: rows(request.oid, [reads * 1000, 0], "Counter32") };
        }
        default: {
          return { valueType: "Walk", responseTimeMs: 1, varbinds: [] };
        }
      }
    },
  };
}

describe("SnmpInterfacesCollector", () => {
  it("reports status, counters and totals; a down interface is a metric", async () => {
    const outcome = await new SnmpInterfacesCollector().execute({
      config: { sampleMs: 0 },
      client: fakeAgent({ down: true }),
      pluginId: "healthcheck-snmp",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.interfaceCount).toBe(2);
    expect(outcome.result.upCount).toBe(1);
    expect(outcome.result.downCount).toBe(1);
    const details = JSON.parse(outcome.result.interfaceDetails) as Record<string, { operStatus: string }>;
    expect(details["eth1"]?.operStatus).toBe("down");
  });

  it("computes rates from a second sample", async () => {
    const outcome = await new SnmpInterfacesCollector().execute({
      config: { sampleMs: 50 },
      client: fakeAgent(),
      pluginId: "healthcheck-snmp",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.totalInBitsPerSecond).toBeGreaterThan(0);
  });

  it("reports the real traffic of a slow device", async () => {
    // 100 kB/s on every counter; each walk takes 150 ms, the sample 50 ms, and
    // the device answers one walk at a time.
    const startedAt = performance.now();
    let queue: Promise<unknown> = Promise.resolve();
    const client: SnmpTransportClient = {
      exec: (request) => {
        const next = queue.then(async (): Promise<SnmpResult> => {
          if (request.operation !== "walk") throw new Error("only walks expected");
          const counters: string[] = [IFX_COLUMNS.hcInOctets, IFX_COLUMNS.hcOutOctets];
          if (request.oid === IF_COLUMNS.descr) {
            return { valueType: "Walk", responseTimeMs: 1, varbinds: [vb(`${request.oid}.1`, "eth0", "OctetString")] };
          }
          if (!counters.includes(request.oid)) return { valueType: "Walk", responseTimeMs: 1, varbinds: [] };
          await Bun.sleep(75);
          const octets = Math.round((performance.now() - startedAt) * 100);
          await Bun.sleep(75);
          return { valueType: "Walk", responseTimeMs: 150, varbinds: [vb(`${request.oid}.1`, String(octets), "Counter64")] };
        });
        queue = next;
        return next;
      },
    };
    const { result } = await new SnmpInterfacesCollector().execute({
      config: { sampleMs: 50 },
      client,
      pluginId: "healthcheck-snmp",
    });
    for (const rate of [result.totalInBitsPerSecond, result.totalOutBitsPerSecond]) {
      expect(rate).toBeGreaterThan(800_000 * 0.8);
      expect(rate).toBeLessThan(800_000 * 1.2);
    }
  });

  it("a device without IF-MIB is zero interfaces, not an error", async () => {
    const outcome = await new SnmpInterfacesCollector().execute({
      config: { sampleMs: 0 },
      client: { exec: async () => ({ valueType: "Walk", responseTimeMs: 1, varbinds: [] }) },
      pluginId: "healthcheck-snmp",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.interfaceCount).toBe(0);
  });

  it("an agent that never answers is a transport failure", async () => {
    const outcome = await new SnmpInterfacesCollector().execute({
      config: { sampleMs: 0 },
      client: { exec: async () => ({ valueType: "error", responseTimeMs: 2000, error: "Request timed out" }) },
      pluginId: "healthcheck-snmp",
    });
    expect(outcome.error).toBe("Request timed out");
  });
});
