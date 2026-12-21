import { z } from "zod";
import { field, defineCollectorResult } from "@checkstack/common";
import {
  Versioned,
  configString,
  MAX_HOSTNAME_CHARS,
} from "@checkstack/backend-api";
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
  healthResultBoolean,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  dnsTransportPlugin,
  type DnsNameserverAnswer,
  type DnsTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const consistencyConfigSchema = z.object({
  hostname: configString({ "x-templatable": true })
    .min(1)
    .max(MAX_HOSTNAME_CHARS)
    .describe(
      "Name to look up on every authoritative nameserver. Supports templating, e.g. {{ environment.hostname }}",
    ),
  recordType: field
    .enum(["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SOA", "SRV", "CAA", "PTR"], {
      label: "Record type",
      description: "DNS record type to compare",
      labels: {
        A: { label: "A", description: "IPv4 address" },
        AAAA: { label: "AAAA", description: "IPv6 address" },
        CNAME: { label: "CNAME", description: "Canonical name (alias)" },
        MX: { label: "MX", description: "Mail exchanger" },
        TXT: { label: "TXT", description: "Text record" },
        NS: { label: "NS", description: "Name server" },
        SOA: {
          label: "SOA",
          description: "Start of authority (a differing serial shows a stuck zone transfer)",
        },
        SRV: { label: "SRV", description: "Service location" },
        CAA: { label: "CAA", description: "Allowed certificate authorities" },
        PTR: { label: "PTR", description: "Reverse lookup (enter an IP address)" },
      },
    })
    .default("SOA"),
  zone: configString({ "x-templatable": true })
    .max(MAX_HOSTNAME_CHARS)
    .optional()
    .describe(
      "Zone whose nameservers to ask. Leave empty to find the zone by walking up from the name.",
    )
    .meta({ title: "Zone" }),
  nameservers: z
    .array(
      z.string().min(1).max(MAX_HOSTNAME_CHARS).describe("A nameserver as host or host:port"),
    )
    .max(16)
    .optional()
    .describe(
      "Compare these servers (host or host:port) instead of discovering the zone's NS records. Useful for a private or hidden-primary setup.",
    )
    .meta({ title: "Explicit nameservers" }),
});

export type ConsistencyConfig = z.infer<typeof consistencyConfigSchema>;

const renderedRequiredSchema = z.string().trim().min(1);

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const consistencyResultSchema = healthResultSchema({
  consistent: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Consistent",
    "x-chart-true-label": "consistent",
    "x-chart-false-label": "diverging",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  distinctAnswers: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Distinct answers",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }),
  nameserverCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Nameservers",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }),
  answeredCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Answered",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  unreachableCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Unreachable",
    "x-chart-priority": 50,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  zone: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Zone",
    "x-anomaly-enabled": false,
  }),
  /**
   * Per-nameserver answers (JSON of `DnsNameserverAnswer[]`). Ephemeral:
   * captured with the run, never stored as a metric.
   */
  perNameserver: healthResultString({
    "x-chart-label": "Per-nameserver answers",
    "x-ephemeral": true,
  }),
  resolutionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Resolution time",
    "x-chart-unit": "ms",
    "x-chart-priority": 60,
    "x-anomaly-enabled": false,
  }),
});

export type ConsistencyResult = z.infer<typeof consistencyResultSchema>;

const consistencyAggregatedFields = {
  consistentRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Consistent rate",
    "x-chart-unit": "%",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
  avgResolutionTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg resolution time",
    "x-chart-unit": "ms",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }),
};

export type ConsistencyAggregatedResult = InferAggregatedResult<
  typeof consistencyAggregatedFields
>;

/** What this result means to a user: assertable fields, default rules. */
export const consistencyResultContract = defineCollectorResult({
  schema: consistencyResultSchema,
  assertable: {
    consistent: { label: "Consistent", symptom: "gave inconsistent answers", kind: "boolean" },
    distinctAnswers: { label: "Distinct answers", symptom: "gave an unexpected number of different answers", kind: "number" },
    nameserverCount: { label: "Nameservers", symptom: "has an unexpected number of nameservers", kind: "number" },
    answeredCount: { label: "Nameservers that answered", symptom: "had too few nameservers answer", kind: "number" },
    unreachableCount: { label: "Unreachable nameservers", symptom: "had unreachable nameservers", kind: "number" },
    zone: { label: "Zone", symptom: "has an unexpected zone", kind: "string" },
    perNameserver: { label: "Per-nameserver answers", symptom: "had unexpected answers from a nameserver", kind: "json" },
    resolutionTimeMs: { label: "Resolution time", symptom: "resolved too slowly", kind: "duration", unit: "ms" },
  },
  defaults: [{ field: "consistent", operator: "isTrue" }],
});

/**
 * Compare the answers of the reachable servers. Two servers are consistent when
 * they return the same SET of values for the same rcode; ordering is ignored
 * (round-robin servers rotate it). Pure so it is unit-testable on its own.
 */
export function summarizeConsistency({
  answers,
}: {
  answers: DnsNameserverAnswer[];
}): {
  consistent: boolean;
  distinctAnswers: number;
  answeredCount: number;
  unreachableCount: number;
} {
  const answered = answers.filter((answer) => answer.error === undefined);
  const signatures = new Set(
    answered.map((answer) =>
      JSON.stringify([answer.rcode ?? "", answer.values.toSorted()]),
    ),
  );
  return {
    consistent: signatures.size <= 1,
    distinctAnswers: signatures.size,
    answeredCount: answered.length,
    unreachableCount: answers.length - answered.length,
  };
}

// ============================================================================
// CONSISTENCY COLLECTOR
// ============================================================================

/**
 * Asks every authoritative nameserver of a zone for the same record and
 * reports whether they agree. Catches a stuck zone transfer, a forgotten
 * secondary and half-finished migrations, which a single resolver hides.
 */
export class ConsistencyCollector implements CollectorStrategy<
  DnsTransportClient,
  ConsistencyConfig,
  ConsistencyResult,
  typeof consistencyAggregatedFields
> {
  id = "consistency";
  label = "Nameserver consistency";
  instanceNoun = { singular: "nameserver check", plural: "nameserver checks" };
  description =
    "Ask every authoritative nameserver of a zone and check they all give the same answer";

  supportedPlugins = [dnsTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: ConsistencyConfig | undefined;
    result: ConsistencyResult | undefined;
  }): string | undefined {
    return config?.hostname
      ? `${config.recordType} ${config.hostname} on all nameservers`
      : undefined;
  }

  config = new Versioned({ version: 1, schema: consistencyConfigSchema });
  result = new Versioned({ version: 1, schema: consistencyResultSchema });
  resultContract = consistencyResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: consistencyAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: ConsistencyConfig;
    client: DnsTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<ConsistencyResult>> {
    const startTime = Date.now();
    const empty: ConsistencyResult = {
      consistent: false,
      distinctAnswers: 0,
      nameserverCount: 0,
      answeredCount: 0,
      unreachableCount: 0,
      zone: "",
      perNameserver: "[]",
      resolutionTimeMs: 0,
    };

    const hostname = renderedRequiredSchema.safeParse(config.hostname);
    if (!hostname.success) {
      return {
        result: empty,
        error:
          `Rendered hostname is empty: ${JSON.stringify(config.hostname)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      };
    }

    const response = await client.exec({
      action: "consistency",
      hostname: hostname.data,
      recordType: config.recordType,
      ...(config.zone?.trim() ? { zone: config.zone.trim() } : {}),
      ...(config.nameservers?.length ? { nameservers: config.nameservers } : {}),
    });
    const resolutionTimeMs = Date.now() - startTime;

    if (response.error || !response.consistency) {
      return {
        result: { ...empty, resolutionTimeMs },
        error: response.error ?? "The nameserver check returned no answers",
      };
    }

    const { zone, nameservers } = response.consistency;
    return {
      result: {
        ...summarizeConsistency({ answers: nameservers }),
        nameserverCount: nameservers.length,
        zone,
        perNameserver: JSON.stringify(nameservers),
        resolutionTimeMs,
      },
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: ConsistencyAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<ConsistencyResult>;
  }): ConsistencyAggregatedResult {
    const metadata = run.metadata;
    return {
      consistentRate: mergeRate({
        existing: existing?.consistentRate,
        success: metadata?.consistent,
      }),
      avgResolutionTimeMs: mergeAverage({
        existing: existing?.avgResolutionTimeMs,
        value: metadata?.resolutionTimeMs,
      }),
    };
  }
}
