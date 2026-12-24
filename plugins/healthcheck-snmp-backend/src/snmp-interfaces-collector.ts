import { z } from "zod";
import { extractErrorMessage, Versioned } from "@checkstack/common";
import { defineCollectorResult, field } from "@checkstack/common";
import { MAX_IDENTIFIER_CHARS } from "@checkstack/backend-api";
import {
  aggregatedAverage,
  aggregatedCounter,
  mergeAverage,
  mergeCounter,
  VersionedAggregated,
  type CollectorResult,
  type CollectorStrategy,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  IF_COLUMNS,
  IFX_COLUMNS,
  buildInterfaceEntries,
  indexColumn,
  pickOctets,
  totalInterfaces,
  type InterfaceSnapshot,
} from "./snmp-interfaces";
import {
  snmpTransportPlugin,
  type SnmpTransportClient,
  type SnmpVarbindResult,
} from "./transport-client";

/** Interfaces read per column; far above any real device's table. */
const MAX_INTERFACES = 512;

const interfacesConfigSchema = z.object({
  interfaces: z
    .array(
      z.string().min(1).max(MAX_IDENTIFIER_CHARS).describe("An interface name, e.g. eth0"),
    )
    .max(64)
    .optional()
    .describe(
      "Only these interfaces (by name, e.g. eth0 or GigabitEthernet0/1). Leave empty to read every interface.",
    )
    .meta({ title: "Interfaces" }),
  sampleMs: field
    .duration({
      label: "Rate sample",
      description:
        "Read the traffic and error counters twice this far apart to compute rates. 0 skips the second read and reports counters only.",
      storedAs: "ms",
      min: "0ms",
      max: "10s",
      integer: true,
    })
    .default(1000),
});

export type SnmpInterfacesConfig = z.infer<typeof interfacesConfigSchema>;

const interfacesResultSchema = healthResultSchema({
  interfaceCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Interfaces",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  upCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Interfaces up",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  downCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Interfaces down",
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
  totalInBitsPerSecond: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Inbound traffic",
    "x-chart-unit": "bit/s",
    "x-chart-priority": 40,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }).optional(),
  totalOutBitsPerSecond: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Outbound traffic",
    "x-chart-unit": "bit/s",
    "x-chart-priority": 50,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }).optional(),
  busiestInBitsPerSecond: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Busiest inbound interface",
    "x-chart-unit": "bit/s",
    "x-chart-priority": 60,
    "x-anomaly-enabled": false,
  }).optional(),
  busiestOutBitsPerSecond: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Busiest outbound interface",
    "x-chart-unit": "bit/s",
    "x-chart-priority": 70,
    "x-anomaly-enabled": false,
  }).optional(),
  errorsPerSecond: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Interface errors",
    "x-chart-unit": "/s",
    "x-chart-priority": 80,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }).optional(),
  /**
   * Per-interface details (JSON of `Record<name, InterfaceEntry>`). Ephemeral:
   * kept with the run for assertions, never stored as a metric.
   */
  interfaceDetails: healthResultString({
    "x-chart-label": "Interface details",
    "x-ephemeral": true,
  }),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Response time",
    "x-chart-unit": "ms",
    "x-chart-good-direction": "down",
    "x-chart-priority": 90,
    "x-anomaly-enabled": false,
  }),
});

export type SnmpInterfacesResult = z.infer<typeof interfacesResultSchema>;

const interfacesAggregatedFields = {
  avgInBitsPerSecond: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg inbound traffic",
    "x-chart-unit": "bit/s",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  avgOutBitsPerSecond: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg outbound traffic",
    "x-chart-unit": "bit/s",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }),
  downInterfaceRuns: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Runs with an interface down",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }),
};

export type SnmpInterfacesAggregatedResult = InferAggregatedResult<
  typeof interfacesAggregatedFields
>;

/** What this result means to a user: assertable fields, default rules. */
export const snmpInterfacesResultContract = defineCollectorResult({
  schema: interfacesResultSchema,
  assertable: {
    interfaceCount: { label: "Interfaces", symptom: "has an unexpected number of interfaces", kind: "number" },
    upCount: { label: "Interfaces up", symptom: "has too few interfaces up", kind: "number" },
    downCount: { label: "Interfaces down", symptom: "has interfaces down", kind: "number" },
    totalInBitsPerSecond: { label: "Inbound traffic", symptom: "has unexpected inbound traffic", kind: "number", unit: "bit/s" },
    totalOutBitsPerSecond: { label: "Outbound traffic", symptom: "has unexpected outbound traffic", kind: "number", unit: "bit/s" },
    busiestInBitsPerSecond: { label: "Busiest inbound interface", symptom: "has an overloaded inbound interface", kind: "number", unit: "bit/s" },
    busiestOutBitsPerSecond: { label: "Busiest outbound interface", symptom: "has an overloaded outbound interface", kind: "number", unit: "bit/s" },
    errorsPerSecond: { label: "Interface errors per second", symptom: "has interface errors", kind: "number" },
    interfaceDetails: { label: "Interface details", symptom: "has unexpected interface details", kind: "json" },
    responseTimeMs: { label: "Response time", symptom: "responded too slowly", kind: "duration", unit: "ms" },
  },
});

const EMPTY_RESULT: SnmpInterfacesResult = {
  interfaceCount: 0,
  upCount: 0,
  downCount: 0,
  interfaceDetails: "{}",
  responseTimeMs: 0,
};

/** Walk one column; a transport error is thrown to the caller. */
async function walkColumn({
  client,
  oid,
}: {
  client: SnmpTransportClient;
  oid: string;
}): Promise<SnmpVarbindResult[]> {
  const response = await client.exec({
    operation: "walk",
    oid,
    maxEntries: MAX_INTERFACES,
  });
  if (response.error) throw new Error(response.error);
  return response.varbinds ?? [];
}

/** Read the counter columns (64-bit preferred) into one snapshot. */
async function readCounters({
  client,
}: {
  client: SnmpTransportClient;
}): Promise<
  Pick<InterfaceSnapshot, "inOctets" | "outOctets" | "inErrors" | "outErrors">
> {
  const [hcIn, hcOut, legacyIn, legacyOut, inErrors, outErrors] =
    await Promise.all([
      walkColumn({ client, oid: IFX_COLUMNS.hcInOctets }),
      walkColumn({ client, oid: IFX_COLUMNS.hcOutOctets }),
      walkColumn({ client, oid: IF_COLUMNS.inOctets }),
      walkColumn({ client, oid: IF_COLUMNS.outOctets }),
      walkColumn({ client, oid: IF_COLUMNS.inErrors }),
      walkColumn({ client, oid: IF_COLUMNS.outErrors }),
    ]);
  return {
    inOctets: pickOctets({
      hc: indexColumn({ varbinds: hcIn, column: IFX_COLUMNS.hcInOctets }),
      legacy: indexColumn({ varbinds: legacyIn, column: IF_COLUMNS.inOctets }),
    }),
    outOctets: pickOctets({
      hc: indexColumn({ varbinds: hcOut, column: IFX_COLUMNS.hcOutOctets }),
      legacy: indexColumn({ varbinds: legacyOut, column: IF_COLUMNS.outOctets }),
    }),
    inErrors: indexColumn({ varbinds: inErrors, column: IF_COLUMNS.inErrors }),
    outErrors: indexColumn({ varbinds: outErrors, column: IF_COLUMNS.outErrors }),
  };
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Interface traffic and errors from IF-MIB. A preset over SNMP walks: it reads
 * names, oper status and the in/out octet and error counters (64-bit counters
 * when the device has them), then, with a rate sample, reads the counters again
 * to turn them into bit/s and errors/s inside ONE run (no state kept between
 * runs). An interface being down or an error counter climbing is a metric the
 * user asserts on, never a failure of the check.
 */
export class SnmpInterfacesCollector implements CollectorStrategy<
  SnmpTransportClient,
  SnmpInterfacesConfig,
  SnmpInterfacesResult,
  typeof interfacesAggregatedFields
> {
  id = "snmp-interfaces";
  label = "Interface traffic and errors";
  instanceNoun = { singular: "interface", plural: "interfaces" };
  description =
    "Interface status, traffic and errors from IF-MIB, with rates over a short sample";

  supportedPlugins = [snmpTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: SnmpInterfacesConfig | undefined;
    result: SnmpInterfacesResult | undefined;
  }): string | undefined {
    if (!config) return undefined;
    return config.interfaces?.length
      ? `Interfaces ${config.interfaces.join(", ")}`
      : "All interfaces";
  }

  config = new Versioned({ version: 1, schema: interfacesConfigSchema });
  result = new Versioned({ version: 1, schema: interfacesResultSchema });
  resultContract = snmpInterfacesResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: interfacesAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: SnmpInterfacesConfig;
    client: SnmpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SnmpInterfacesResult>> {
    const start = performance.now();
    const elapsed = (): number =>
      Math.max(0, Math.round(performance.now() - start));

    try {
      const [ifDescr, ifName, operStatus] = await Promise.all([
        walkColumn({ client, oid: IF_COLUMNS.descr }),
        walkColumn({ client, oid: IFX_COLUMNS.name }),
        walkColumn({ client, oid: IF_COLUMNS.operStatus }),
      ]);
      const descrByIndex = indexColumn({ varbinds: ifDescr, column: IF_COLUMNS.descr });
      const nameByIndex = indexColumn({ varbinds: ifName, column: IFX_COLUMNS.name });
      const names = new Map<string, string>();
      for (const [index, descr] of descrByIndex) {
        const name = nameByIndex.get(index)?.valueString || descr.valueString;
        names.set(index, name || index);
      }

      const firstReadAt = performance.now();
      const first: InterfaceSnapshot = {
        names,
        operStatus: indexColumn({ varbinds: operStatus, column: IF_COLUMNS.operStatus }),
        ...(await readCounters({ client })),
      };

      let second: InterfaceSnapshot | undefined;
      let seconds = 0;
      if (config.sampleMs > 0) {
        await sleep(config.sampleMs);
        second = { ...first, ...(await readCounters({ client })) };
        seconds = (performance.now() - firstReadAt) / 1000;
      }

      const entries = buildInterfaceEntries({
        first,
        second,
        seconds,
        only: config.interfaces,
      });
      return {
        result: {
          ...totalInterfaces({ entries }),
          interfaceDetails: JSON.stringify(entries),
          responseTimeMs: elapsed(),
        },
      };
    } catch (error) {
      // Only a walk that could not complete lands here: an agent without
      // IF-MIB answers with empty walks (zero interfaces), which is a metric.
      return {
        result: { ...EMPTY_RESULT, responseTimeMs: elapsed() },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: SnmpInterfacesAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<SnmpInterfacesResult>;
  }): SnmpInterfacesAggregatedResult {
    const metadata = run.metadata;
    return {
      avgInBitsPerSecond: mergeAverage({
        existing: existing?.avgInBitsPerSecond,
        value: metadata?.totalInBitsPerSecond,
      }),
      avgOutBitsPerSecond: mergeAverage({
        existing: existing?.avgOutBitsPerSecond,
        value: metadata?.totalOutBitsPerSecond,
      }),
      downInterfaceRuns: mergeCounter({
        existing: existing?.downInterfaceRuns,
        increment: (metadata?.downCount ?? 0) > 0,
      }),
    };
  }
}
