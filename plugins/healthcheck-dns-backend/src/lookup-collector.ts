import { z } from "zod";
import {
  field,
  defineCollectorResult,
  Versioned,
  configString,
} from "@checkstack/common";
import { MAX_HOSTNAME_CHARS } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeRate,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultBoolean,
  healthResultArray,
  healthResultSchema, dnsRecordsViewer } from "@checkstack/healthcheck-common";
import {
  dnsTransportPlugin,
  type DnsTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const lookupConfigSchema = z.object({
  // Templatable: supports `{{ environment.hostname }}` so one config covers N
  // environments. Presence is enforced POST-RENDER in `execute` (an empty
  // render must not silently resolve nothing and look healthy).
  hostname: configString({ "x-templatable": true, "x-placeholder": "www.example.com" })
    .min(1)
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name to look up."),
  recordType: field
    .enum(["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SOA", "SRV", "CAA", "PTR"], {
      label: "Record type",
      description: "What to ask for: A finds an IPv4 address, MX a mail server.",
      labels: {
        A: { label: "A", description: "IPv4 address" },
        AAAA: { label: "AAAA", description: "IPv6 address" },
        CNAME: { label: "CNAME", description: "Canonical name (alias)" },
        MX: { label: "MX", description: "Mail exchanger" },
        TXT: { label: "TXT", description: "Text record" },
        NS: { label: "NS", description: "Name server" },
        SOA: {
          label: "SOA",
          description: "Start of authority: primary server, contact, serial and timers",
        },
        SRV: {
          label: "SRV",
          description: "Service location: priority, weight, port and target",
        },
        CAA: {
          label: "CAA",
          description: "Certificate authorities allowed to issue for the name",
        },
        PTR: {
          label: "PTR",
          description:
            "Reverse lookup. Enter an IP address and it is turned into its in-addr.arpa / ip6.arpa name",
        },
      },
    })
    .default("A"),
  checkDnssec: z
    .boolean()
    .optional()
    .describe(
      "Also ask the resolver whether it validated the answer with DNSSEC (the AD flag). Only meaningful with a validating resolver you trust.",
    )
    .meta({ title: "Report DNSSEC validation" }),
  // Templatable: an empty render falls back to the system default resolver.
  nameserver: configString({ "x-templatable": true })
    .max(MAX_HOSTNAME_CHARS)
    .optional()
    .describe(
      "Name server to ask, as host or host:port. Empty asks the one of the check's connection.",
    )
    .meta({ title: "Name server" }),
});

export type LookupConfig = z.infer<typeof lookupConfigSchema>;

/**
 * Post-render validator for the required `hostname`. The stored value is a
 * templatable string, so presence cannot be checked at store time; the executor
 * renders `{{ environment.* }}` per environment, then this rejects a render that
 * collapsed to empty/whitespace. An empty hostname is a config error that
 * prevents the probe from running - transport-failure semantics - not a
 * "healthy" empty resolution.
 */
const renderedRequiredSchema = z.string().trim().min(1);

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const lookupResultSchema = healthResultSchema({
  values: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "Resolved values",
    "x-chart-priority": 50,
    "x-anomaly-enabled": false,
  }),
  recordCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Record count",
    "x-chart-priority": 90,
    // Off by default: the number of records a name returns legitimately
    // varies run to run (round-robin A sets, CDN rotation, MX/NS changes),
    // so a learned baseline over it produces alert fatigue rather than real
    // problems. Failed lookups are already covered by success rate. Still
    // chartable; users can opt in for names they know are fixed-size.
    "x-anomaly-enabled": false,
  }),
  // The resolver's AD flag. A metric about THAT resolver's verdict, not a
  // validation Checkstack performs itself: absent unless `checkDnssec` is on.
  dnssecValidated: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "DNSSEC validated",
    "x-chart-true-label": "validated",
    "x-chart-false-label": "not validated",
    "x-chart-priority": 40,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }).optional(),
  resolutionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Resolution time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    // Latency is a stable, baseline-able signal. Err wider and debounce so a
    // single slow lookup does not page; floors keep fast resolvers from
    // alerting on small absolute jitter.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
});

export type LookupResult = z.infer<typeof lookupResultSchema>;

// Aggregated result fields definition
const lookupAggregatedFields = {
  avgResolutionTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg resolution time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    // Bucket-averaged latency. Wider band plus debounce keeps a single slow
    // bucket from paging; floors avoid alerting on small absolute drift.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-chart-priority": 20,
    // Availability percent: the primary real-problem signal. Debounce one
    // bucket of transient dips and require a few percent of real drop before
    // alerting.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
};

// Type inferred from field definitions
export type LookupAggregatedResult = InferAggregatedResult<
  typeof lookupAggregatedFields
>;

// ============================================================================
// LOOKUP COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const lookupResultContract = defineCollectorResult({
  schema: lookupResultSchema,
  assertable: {
    values: { label: "Resolved values", symptom: "resolved to unexpected values", kind: "list" },
    recordCount: { label: "Record count", symptom: "returned an unexpected number of records", kind: "number" },
    dnssecValidated: { label: "DNSSEC validated", symptom: "failed DNSSEC validation", kind: "boolean" },
    resolutionTimeMs: { label: "Resolution time", symptom: "resolved too slowly", kind: "duration", unit: "ms" },
  },
  viewer: dnsRecordsViewer,
  defaults: [
    { field: "recordCount", operator: "greaterThan", value: 0, expectedType: "number" },
  ],
});

/**
 * Built-in DNS lookup collector.
 * Resolves DNS records and checks results.
 */
export class LookupCollector implements CollectorStrategy<
  DnsTransportClient,
  LookupConfig,
  LookupResult,
  typeof lookupAggregatedFields
> {
  id = "lookup";
  label = "DNS lookup";
  instanceNoun = { singular: "lookup", plural: "lookups" };
  description = "Resolve DNS records and check the results";

  supportedPlugins = [dnsTransportPlugin];

  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: LookupConfig | undefined;
    result: LookupResult | undefined;
  }): string | undefined {
    if (!config?.hostname) return undefined;
    const lookup = `${config.recordType} ${config.hostname}`;
    return config.nameserver ? `${lookup} @${config.nameserver}` : lookup;
  }

  config = new Versioned({ version: 1, schema: lookupConfigSchema });
  result = new Versioned({ version: 1, schema: lookupResultSchema });
  resultContract = lookupResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: lookupAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: LookupConfig;
    client: DnsTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<LookupResult>> {
    const startTime = Date.now();

    // Post-render guard: `hostname` is a templatable string, so `.min(1)` cannot
    // meaningfully run at store time against a template. The executor has already
    // rendered `{{ environment.* }}` into `config.hostname`; reject a render that
    // collapsed to empty so the run fails clearly as a transport/config error
    // instead of returning a "healthy" empty resolution.
    const hostname = renderedRequiredSchema.safeParse(config.hostname);
    if (!hostname.success) {
      return {
        result: {
          values: [],
          recordCount: 0,
          resolutionTimeMs: Date.now() - startTime,
        },
        error:
          `Rendered hostname is empty: ${JSON.stringify(config.hostname)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      };
    }

    const nameserver = config.nameserver?.trim();
    const response = await client.exec({
      hostname: hostname.data,
      recordType: config.recordType,
      ...(nameserver ? { nameserver } : {}),
      ...(config.checkDnssec ? { dnssec: true } : {}),
    });

    const resolutionTimeMs = Date.now() - startTime;

    return {
      result: {
        values: response.values,
        recordCount: response.values.length,
        ...(response.authenticatedData === undefined
          ? {}
          : { dnssecValidated: response.authenticatedData }),
        resolutionTimeMs,
      },
      error: response.error,
    };
  }

  mergeResult(
    { existing, run }: { existing: LookupAggregatedResult | undefined; run: HealthCheckRunForAggregation<LookupResult> },
  ): LookupAggregatedResult {
    const metadata = run.metadata;

    // Merge success rate (recordCount > 0 means success)
    const isSuccess = (metadata?.recordCount ?? 0) > 0;

    return {
      avgResolutionTimeMs: mergeAverage(
        { existing: existing?.avgResolutionTimeMs, value: metadata?.resolutionTimeMs },
      ),
      successRate: mergeRate({ existing: existing?.successRate, success: isSuccess }),
    };
  }
}
