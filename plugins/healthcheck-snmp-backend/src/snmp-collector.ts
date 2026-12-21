import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import {
  Versioned,
  configString,
  MAX_PATH_CHARS,
} from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
} from "@checkstack/healthcheck-backend-api";
import {
  snmpResultSchema,
  createSnmpAggregatedResult,
  snmpAggregatedFields,
  mergeSnmpAggregated,
  type SnmpResult,
  type SnmpAggregatedResult,
} from "./schemas";
import {
  snmpTransportPlugin,
  type SnmpTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

/**
 * Per-check config: which OID to read. The connection (host / credentials)
 * lives on the strategy config, so the collector only carries the operation.
 */
const snmpCollectorConfigSchema = z.object({
  // Templatable: supports `{{ environment.oid }}` so one check config fans out
  // across N environments. `.min(1)` still guards the STORED value (a `{{ }}`
  // template is non-empty); the CONCRETE rendered OID is re-checked POST-RENDER
  // in `execute` because an empty render must not run as a successful GET.
  oid: configString({ "x-templatable": true })
    .min(1)
    .max(MAX_PATH_CHARS)
    .describe(
      "Object identifier (OID) to query, e.g. 1.3.6.1.2.1.1.3.0. Supports templating, e.g. {{ environment.oid }}",
    )
    .meta({ title: "OID" }),
});

export type SnmpCollectorConfig = z.infer<typeof snmpCollectorConfigSchema>;

/**
 * Post-render validator for the rendered `oid`. An empty render (e.g. an
 * env-less run resolving `{{ environment.oid }}` to "") is a config error that
 * prevents the probe - transport-failure semantics - not a healthy empty GET.
 */
const renderedOidSchema = z.string().trim().min(1);

// ============================================================================
// SNMP COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const snmpResultContract = defineCollectorResult({
  schema: snmpResultSchema,
  assertable: {
    value: { label: "OID value", symptom: "returned an unexpected value", kind: "number" },
    valueString: { label: "OID value (text)", symptom: "had an unexpected text value", kind: "string" },
    valueType: { label: "SNMP type", symptom: "returned an unexpected value type", kind: "string" },
    responseTimeMs: { label: "Response time", symptom: "responded too slowly", kind: "duration", unit: "ms" },
    error: { label: "Error", symptom: "reported an error", kind: "string" },
  },
});

/**
 * Built-in SNMP collector. Reads a single OID and exposes the returned value,
 * its SNMP type, and the round-trip time as assertable metrics. Only a genuine
 * transport failure (surfaced as `error` by the transport client) fails the
 * collector; every value the agent returns - including exception varbinds - is
 * a completed response the user asserts on.
 */
export class SnmpCollector implements CollectorStrategy<
  SnmpTransportClient,
  SnmpCollectorConfig,
  SnmpResult,
  typeof snmpAggregatedFields
> {
  id = "snmp";
  label = "SNMP GET";
  instanceNoun = { singular: "OID", plural: "OIDs" };
  description = "Read an SNMP OID and check its value";

  supportedPlugins = [snmpTransportPlugin];

  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: SnmpCollectorConfig | undefined;
    result: SnmpResult | undefined;
  }): string | undefined {
    return config?.oid ? `OID ${config.oid}` : undefined;
  }

  config = new Versioned({ version: 1, schema: snmpCollectorConfigSchema });
  result = new Versioned({ version: 1, schema: snmpResultSchema });
  resultContract = snmpResultContract;
  aggregatedResult = createSnmpAggregatedResult();

  async execute({
    config,
    client,
  }: {
    config: SnmpCollectorConfig;
    client: SnmpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SnmpResult>> {
    // Post-render guard: `oid` is a templatable string, so `.min(1)` cannot run
    // at store time. The executor has already rendered `{{ environment.* }}`
    // into `config.oid`; reject a render that collapsed to empty here so the run
    // fails clearly instead of issuing a GET for an empty OID.
    const oid = renderedOidSchema.safeParse(config.oid);
    if (!oid.success) {
      return {
        result: {
          valueType: "error",
          responseTimeMs: 0,
        },
        error:
          `Rendered OID is empty: ${JSON.stringify(config.oid)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      };
    }

    const response = await client.exec({ oid: oid.data });

    return {
      result: {
        value: response.value,
        valueString: response.valueString,
        valueType: response.valueType,
        responseTimeMs: response.responseTimeMs,
      },
      error: response.error,
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: SnmpAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<SnmpResult>;
  }): SnmpAggregatedResult {
    return mergeSnmpAggregated(existing, run);
  }
}
