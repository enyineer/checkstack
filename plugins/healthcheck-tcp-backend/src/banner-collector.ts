import { z } from "zod";
import { defineCollectorResult, Versioned } from "@checkstack/common";
import { MAX_TIMEOUT_MS } from "@checkstack/backend-api";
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
  healthResultString,
  healthResultBoolean,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import {
  tcpTransportPlugin,
  type TcpTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const bannerConfigSchema = z.object({
  timeout: z
    .number()
    .int()
    .min(100)
    .max(MAX_TIMEOUT_MS)
    .default(5000)
    .describe(
      "How long to wait for the server's greeting (banner), in milliseconds (100 to 600000)",
    )
    .meta({ title: "Greeting timeout" }),
});

export type BannerConfig = z.infer<typeof bannerConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const bannerResultSchema = healthResultSchema({
  banner: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Banner",
    "x-anomaly-enabled": false,
  }).optional(),
  hasBanner: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Has banner",
    "x-chart-true-label": "present",
    "x-chart-false-label": "absent",
    // Whether a server emits a banner is protocol/configuration dependent and
    // can legitimately flip run-to-run (timing, quiet protocols, partial
    // reads). It does not map to a real availability problem on its own, so a
    // dominance flip here is an alert-fatigue source. Charting stays available;
    // alerting is off by default.
    "x-anomaly-enabled": false,
  }),
  readTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Read time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
});

export type BannerResult = z.infer<typeof bannerResultSchema>;

// Aggregated result fields definition
const bannerAggregatedFields = {
  avgReadTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg read time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Latency aggregate: widen the band and require practical-significance
    // floors so fast banner reads do not alert on small jitter.
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  bannerRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Banner rate",
    "x-chart-unit": "%",
    // Banner presence is protocol/configuration dependent and varies legitimately
    // run-to-run; its rate is not a real health signal and would alert on benign
    // fluctuation. Charting stays available; alerting is off by default.
    "x-anomaly-enabled": false,
  }),
};

// Type inferred from field definitions
export type BannerAggregatedResult = InferAggregatedResult<
  typeof bannerAggregatedFields
>;

// ============================================================================
// BANNER COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const bannerResultContract = defineCollectorResult({
  schema: bannerResultSchema,
  assertable: {
    banner: { label: "Banner", symptom: "sent an unexpected banner", kind: "string" },
    hasBanner: { label: "Has banner", symptom: "sent no banner", kind: "boolean" },
    readTimeMs: { label: "Read time", symptom: "took too long to read", kind: "duration", unit: "ms" },
  },
});

/**
 * Built-in TCP banner collector.
 * Reads the initial banner/greeting from a TCP server.
 */
export class BannerCollector implements CollectorStrategy<
  TcpTransportClient,
  BannerConfig,
  BannerResult,
  typeof bannerAggregatedFields
> {
  id = "banner";
  label = "TCP banner";
  instanceNoun = { singular: "banner", plural: "banners" };
  description = "Read the initial banner/greeting from the server";

  supportedPlugins = [tcpTransportPlugin];

  allowMultiple = false;

  config = new Versioned({ version: 1, schema: bannerConfigSchema });
  result = new Versioned({ version: 1, schema: bannerResultSchema });
  resultContract = bannerResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: bannerAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: BannerConfig;
    client: TcpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<BannerResult>> {
    const startTime = Date.now();

    const response = await client.exec({
      type: "read",
      timeout: config.timeout,
    });

    const readTimeMs = Date.now() - startTime;

    return {
      result: {
        banner: response.banner,
        hasBanner: !!response.banner,
        readTimeMs,
      },
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: BannerAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<BannerResult>;
  }): BannerAggregatedResult {
    const metadata = run.metadata;

    return {
      avgReadTimeMs: mergeAverage({
        existing: existing?.avgReadTimeMs,
        value: metadata?.readTimeMs,
      }),
      bannerRate: mergeRate({
        existing: existing?.bannerRate,
        success: metadata?.hasBanner,
      }),
    };
  }
}
