import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import {
  Versioned,
  configString,
  MAX_PATH_CHARS,
} from "@checkstack/backend-api";
import {
  type CollectorResult,
  type CollectorStrategy,
  type HealthCheckRunForAggregation,
} from "@checkstack/healthcheck-backend-api";
import {
  buildTableResult,
  createSnmpTableAggregatedResult,
  emptyTableResult,
  mergeSnmpTableAggregated,
  snmpTableAggregatedFields,
  snmpTableResultSchema,
  type SnmpTableAggregatedResult,
  type SnmpTableResult,
} from "./snmp-table";
import {
  snmpTransportPlugin,
  type SnmpTransportClient,
} from "./transport-client";

/** What the multi-OID and walk collectors expose to rules. */
export const snmpTableResultContract = defineCollectorResult({
  schema: snmpTableResultSchema,
  assertable: {
    entryCount: { label: "OIDs returned", symptom: "returned an unexpected number of values", kind: "number" },
    missingCount: { label: "OIDs without a value", symptom: "had OIDs without a value", kind: "number" },
    truncated: { label: "Walk capped", symptom: "returned more than could be listed", kind: "boolean" },
    numericCount: { label: "Numeric values", symptom: "returned an unexpected number of numeric values", kind: "number" },
    sum: { label: "Sum of values", symptom: "had an unexpected sum", kind: "number" },
    min: { label: "Lowest value", symptom: "had an unexpectedly low value", kind: "number" },
    max: { label: "Highest value", symptom: "had an unexpectedly high value", kind: "number" },
    avg: { label: "Average value", symptom: "had an unexpected average", kind: "number" },
    entries: { label: "OID values", symptom: "returned unexpected entries", kind: "json" },
    responseTimeMs: { label: "Response time", symptom: "responded too slowly", kind: "duration", unit: "ms" },
  },
});

// ============================================================================
// MULTI-OID GET
// ============================================================================

const multiConfigSchema = z.object({
  oids: z
    .array(
      configString({ "x-templatable": true })
        .min(1)
        .max(MAX_PATH_CHARS)
        .describe("An object identifier, e.g. 1.3.6.1.2.1.1.3.0"),
    )
    .min(1)
    .max(64)
    .describe(
      "Object identifiers to read in one go, e.g. 1.3.6.1.2.1.1.3.0. Assert on one with a JSONPath over the OID values, such as $['1.3.6.1.2.1.1.3.0'].value",
    )
    .meta({ title: "OIDs" }),
});

export type SnmpMultiConfig = z.infer<typeof multiConfigSchema>;

const renderedOidSchema = z.string().trim().min(1);

/**
 * Reads several OIDs in one check item. Every OID the agent answers (even with
 * `noSuchInstance`) is a completed response: counts, sum/min/max/avg and the
 * per-OID map are metrics to assert on.
 */
export class SnmpMultiCollector implements CollectorStrategy<
  SnmpTransportClient,
  SnmpMultiConfig,
  SnmpTableResult,
  typeof snmpTableAggregatedFields
> {
  id = "snmp-multi";
  label = "SNMP multiple OIDs";
  instanceNoun = { singular: "OID lookup", plural: "OID lookups" };
  description = "Read several SNMP OIDs at once and check their values";

  supportedPlugins = [snmpTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: SnmpMultiConfig | undefined;
    result: SnmpTableResult | undefined;
  }): string | undefined {
    if (!config?.oids?.length) return undefined;
    return config.oids.length === 1
      ? `OID ${config.oids[0]}`
      : `${config.oids.length} OIDs`;
  }

  config = new Versioned({ version: 1, schema: multiConfigSchema });
  result = new Versioned({ version: 1, schema: snmpTableResultSchema });
  resultContract = snmpTableResultContract;
  aggregatedResult = createSnmpTableAggregatedResult();

  async execute({
    config,
    client,
  }: {
    config: SnmpMultiConfig;
    client: SnmpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SnmpTableResult>> {
    // Post-render guard (templatable OIDs): an empty render is a config error
    // that prevents the probe, never a healthy empty read.
    const oids: string[] = [];
    for (const raw of config.oids) {
      const oid = renderedOidSchema.safeParse(raw);
      if (!oid.success) {
        return {
          result: emptyTableResult(),
          error:
            `Rendered OID is empty: ${JSON.stringify(raw)}. ` +
            `Check the {{ environment.* }} templating for this environment.`,
        };
      }
      oids.push(oid.data);
    }

    const response = await client.exec({ operation: "getMany", oids });
    if (response.error) {
      return {
        result: emptyTableResult({ responseTimeMs: response.responseTimeMs }),
        error: response.error,
      };
    }
    return {
      result: buildTableResult({
        varbinds: response.varbinds ?? [],
        responseTimeMs: response.responseTimeMs,
      }),
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: SnmpTableAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<SnmpTableResult>;
  }): SnmpTableAggregatedResult {
    return mergeSnmpTableAggregated({ existing, run });
  }
}

// ============================================================================
// WALK
// ============================================================================

/** Hard ceiling for one walk: bounds memory, result size and run time. */
export const MAX_WALK_ENTRIES = 1000;

const walkConfigSchema = z.object({
  oid: configString({ "x-templatable": true })
    .min(1)
    .max(MAX_PATH_CHARS)
    .describe(
      "Root of the subtree to walk, e.g. 1.3.6.1.2.1.2.2.1.8 (ifOperStatus). Supports templating, e.g. {{ environment.oid }}",
    )
    .meta({ title: "Subtree OID" }),
  maxEntries: z
    .number()
    .int()
    .min(1)
    .max(MAX_WALK_ENTRIES)
    .default(100)
    .describe(
      "Stop after this many rows (1 to 1000). A larger subtree sets Walk capped, so a runaway table cannot slow the check.",
    )
    .meta({ title: "Maximum rows" }),
});

export type SnmpWalkConfig = z.infer<typeof walkConfigSchema>;

/**
 * Walks an SNMP subtree, capped. The agent answering with a table of any size
 * (or with nothing) is a completed probe; the row count, numeric summary and
 * every row are metrics to assert on.
 */
export class SnmpWalkCollector implements CollectorStrategy<
  SnmpTransportClient,
  SnmpWalkConfig,
  SnmpTableResult,
  typeof snmpTableAggregatedFields
> {
  id = "snmp-walk";
  label = "SNMP walk";
  instanceNoun = { singular: "walk", plural: "walks" };
  description = "Walk an SNMP subtree (capped) and check the rows it returns";

  supportedPlugins = [snmpTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: SnmpWalkConfig | undefined;
    result: SnmpTableResult | undefined;
  }): string | undefined {
    return config?.oid ? `Walk ${config.oid}` : undefined;
  }

  config = new Versioned({ version: 1, schema: walkConfigSchema });
  result = new Versioned({ version: 1, schema: snmpTableResultSchema });
  resultContract = snmpTableResultContract;
  aggregatedResult = createSnmpTableAggregatedResult();

  async execute({
    config,
    client,
  }: {
    config: SnmpWalkConfig;
    client: SnmpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SnmpTableResult>> {
    const oid = renderedOidSchema.safeParse(config.oid);
    if (!oid.success) {
      return {
        result: emptyTableResult(),
        error:
          `Rendered OID is empty: ${JSON.stringify(config.oid)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      };
    }

    const response = await client.exec({
      operation: "walk",
      oid: oid.data,
      maxEntries: config.maxEntries,
    });
    if (response.error) {
      return {
        result: emptyTableResult({ responseTimeMs: response.responseTimeMs }),
        error: response.error,
      };
    }
    return {
      result: buildTableResult({
        varbinds: response.varbinds ?? [],
        truncated: response.truncated ?? false,
        responseTimeMs: response.responseTimeMs,
      }),
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: SnmpTableAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<SnmpTableResult>;
  }): SnmpTableAggregatedResult {
    return mergeSnmpTableAggregated({ existing, run });
  }
}
