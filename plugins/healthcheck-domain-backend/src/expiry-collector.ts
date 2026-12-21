import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import {
  Versioned,
  configString,
  MAX_HOSTNAME_CHARS,
} from "@checkstack/backend-api";
import {
  type CollectorResult,
  type CollectorStrategy,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  aggregatedRate,
  mergeAverage,
  mergeMinMax,
  mergeRate,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultArray,
  healthResultBoolean,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  domainTransportPlugin,
  type DomainTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const expiryConfigSchema = z.object({
  // Templatable: supports `{{ environment.domain }}` so one config covers N
  // environments. Presence is enforced POST-RENDER in `execute`.
  domain: configString({ "x-templatable": true })
    .min(1)
    .max(MAX_HOSTNAME_CHARS)
    .describe(
      "Registered domain to check, e.g. example.com (the registered name, not a subdomain). Supports templating, e.g. {{ environment.domain }}",
    )
    .meta({ title: "Domain" }),
});

export type ExpiryConfig = z.infer<typeof expiryConfigSchema>;

const renderedRequiredSchema = z.string().trim().min(1);

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const expiryResultSchema = healthResultSchema({
  registered: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Registered",
    "x-chart-true-label": "registered",
    "x-chart-false-label": "not registered",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  // Days-remaining falls by exactly one per day, a deterministic decay: a
  // learned baseline is the wrong tool, a static threshold is the right one.
  daysRemaining: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Days remaining",
    "x-chart-unit": "days",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }).optional(),
  expiresAt: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Expires at",
    "x-anomaly-enabled": false,
  }).optional(),
  registrar: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Registrar",
    "x-anomaly-enabled": false,
  }).optional(),
  statuses: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "Status codes",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  nameservers: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "Nameservers",
    "x-chart-priority": 50,
    "x-anomaly-enabled": false,
  }),
  lookupMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Lookup time",
    "x-chart-unit": "ms",
    "x-chart-good-direction": "down",
    "x-chart-priority": 60,
    "x-anomaly-enabled": false,
  }),
});

export type ExpiryResult = z.infer<typeof expiryResultSchema>;

const expiryAggregatedFields = {
  avgDaysRemaining: aggregatedAverage({
    "x-chart-type": "gauge",
    "x-chart-label": "Avg days remaining",
    "x-chart-unit": "days",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  minDaysRemaining: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Min days remaining",
    "x-chart-unit": "days",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  registeredRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Registered rate",
    "x-chart-unit": "%",
    "x-chart-priority": 30,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
};

export type ExpiryAggregatedResult = InferAggregatedResult<
  typeof expiryAggregatedFields
>;

/** What this result means to a user: assertable fields, default rules. */
export const expiryResultContract = defineCollectorResult({
  schema: expiryResultSchema,
  assertable: {
    registered: { label: "Registered", symptom: "is not registered", kind: "boolean" },
    daysRemaining: { label: "Days remaining", symptom: "is close to expiring", kind: "number", unit: "days" },
    expiresAt: { label: "Expires at", symptom: "expires at an unexpected time", kind: "string" },
    registrar: { label: "Registrar", symptom: "has an unexpected registrar", kind: "string" },
    statuses: { label: "Status codes", symptom: "has unexpected registry statuses", kind: "list" },
    nameservers: { label: "Nameservers", symptom: "has unexpected nameservers", kind: "list" },
    lookupMs: { label: "Lookup time", symptom: "took too long to look up", kind: "duration", unit: "ms" },
  },
  defaults: [
    { field: "registered", operator: "isTrue" },
    {
      field: "daysRemaining",
      operator: "greaterThan",
      value: 30,
      expectedType: "number",
      severity: "degraded",
    },
  ],
});

// ============================================================================
// EXPIRY COLLECTOR
// ============================================================================

/**
 * Domain registration expiry from the registry's RDAP service. The registry
 * answering - including "no such domain" - is a completed probe; expiry,
 * registrar, status codes and nameservers are metrics the user asserts on.
 */
export class ExpiryCollector implements CollectorStrategy<
  DomainTransportClient,
  ExpiryConfig,
  ExpiryResult,
  typeof expiryAggregatedFields
> {
  id = "expiry";
  label = "Domain expiry";
  instanceNoun = { singular: "domain", plural: "domains" };
  description =
    "Check a domain's registration: days until it expires, registrar, status codes and nameservers";

  supportedPlugins = [domainTransportPlugin];

  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: ExpiryConfig | undefined;
    result: ExpiryResult | undefined;
  }): string | undefined {
    return config?.domain ? `Domain ${config.domain}` : undefined;
  }

  config = new Versioned({ version: 1, schema: expiryConfigSchema });
  result = new Versioned({ version: 1, schema: expiryResultSchema });
  resultContract = expiryResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: expiryAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: ExpiryConfig;
    client: DomainTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<ExpiryResult>> {
    const startTime = Date.now();
    const empty: ExpiryResult = {
      registered: false,
      statuses: [],
      nameservers: [],
      lookupMs: 0,
    };

    // Post-render guard: an empty render must not run as a successful probe.
    const domain = renderedRequiredSchema.safeParse(config.domain);
    if (!domain.success) {
      return {
        result: empty,
        error:
          `Rendered domain is empty: ${JSON.stringify(config.domain)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      };
    }

    const response = await client.exec({ domain: domain.data });
    const lookupMs = Date.now() - startTime;

    if (response.error) {
      return { result: { ...empty, lookupMs }, error: response.error };
    }

    return {
      result: {
        registered: response.registered,
        ...(response.daysRemaining === undefined
          ? {}
          : { daysRemaining: response.daysRemaining }),
        ...(response.expiresAt ? { expiresAt: response.expiresAt } : {}),
        ...(response.registrar ? { registrar: response.registrar } : {}),
        statuses: response.statuses,
        nameservers: response.nameservers,
        lookupMs,
      },
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: ExpiryAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<ExpiryResult>;
  }): ExpiryAggregatedResult {
    const metadata = run.metadata;
    return {
      avgDaysRemaining: mergeAverage({
        existing: existing?.avgDaysRemaining,
        value: metadata?.daysRemaining,
      }),
      minDaysRemaining: mergeMinMax({
        existing: existing?.minDaysRemaining,
        value: metadata?.daysRemaining,
      }),
      registeredRate: mergeRate({
        existing: existing?.registeredRate,
        success: metadata?.registered,
      }),
    };
  }
}
