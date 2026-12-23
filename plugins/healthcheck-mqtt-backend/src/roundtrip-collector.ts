import { z } from "zod";
import {
  field,
  defineCollectorResult,
  extractErrorMessage,
  Versioned,
  configString,
} from "@checkstack/common";
import { MAX_VALUE_CHARS } from "@checkstack/backend-api";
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
} from "@checkstack/healthcheck-common";
import { mqttTransportPlugin, type MqttTransportClient } from "./transport-client";

const LATENCY = {
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
  "x-anomaly-sensitivity": 2,
  "x-anomaly-confirmation-window": 3,
  "x-anomaly-min-absolute-delta": 50,
  "x-anomaly-min-relative-delta": 0.5,
} as const;

const qosField = field
  .enum(["0", "1", "2"], {
    label: "QoS",
    description: "Delivery guarantee: at most once, at least once or exactly once",
    labels: {
      "0": { label: "0 - at most once", description: "Fire and forget" },
      "1": { label: "1 - at least once", description: "Acknowledged by the broker" },
      "2": { label: "2 - exactly once", description: "Four-step handshake" },
    },
  })
  .default("1");

const roundTripConfigSchema = z.object({
  topic: configString({ "x-templatable": true })
    .max(MAX_VALUE_CHARS)
    .default("checkstack/probe")
    .describe(
      "Topic prefix for the probe. A unique suffix is added on every run so concurrent probes never see each other's messages.",
    )
    .meta({ title: "Topic prefix" }),
  qos: qosField,
  waitMs: field
    .duration({
      label: "Wait for the message",
      description: "How long to wait for the message to come back",
      storedAs: "ms",
      presets: ["2s", "5s", "10s", "30s"],
      min: "100ms",
      max: "2m",
      integer: true,
    })
    .default(5000),
});
export type RoundTripConfig = z.infer<typeof roundTripConfigSchema>;

const roundTripResultSchema = healthResultSchema({
  delivered: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Delivered",
    "x-chart-true-label": "delivered",
    "x-chart-false-label": "lost",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  subscribed: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Subscription granted",
    "x-chart-true-label": "granted",
    "x-chart-false-label": "refused",
    "x-anomaly-enabled": false,
  }),
  roundTripMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Round-trip time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }).optional(),
});
export type RoundTripResult = z.infer<typeof roundTripResultSchema>;

const roundTripAggregatedFields = {
  avgRoundTripMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg round-trip time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }),
  deliveredRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Delivery rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type RoundTripAggregatedResult = InferAggregatedResult<typeof roundTripAggregatedFields>;

export const roundTripResultContract = defineCollectorResult({
  schema: roundTripResultSchema,
  assertable: {
    delivered: { label: "Delivered", symptom: "was not delivered", kind: "boolean" },
    subscribed: { label: "Subscription granted", symptom: "was not granted a subscription", kind: "boolean" },
    roundTripMs: { label: "Round-trip time", symptom: "had a slow round trip", kind: "duration", unit: "ms" },
  },
  defaults: [{ field: "delivered", operator: "isTrue" }],
});

/**
 * Subscribes to a unique topic, publishes a message and waits for it to come
 * back. A message that never arrives, or a refused subscription, is a metric
 * (`delivered: false`); only a dropped connection or timeout is an error.
 */
export class RoundTripCollector implements CollectorStrategy<
  MqttTransportClient,
  RoundTripConfig,
  RoundTripResult,
  typeof roundTripAggregatedFields
> {
  id = "roundtrip";
  label = "MQTT publish and subscribe";
  instanceNoun = { singular: "round trip", plural: "round trips" };
  description = "Publish a message and wait for the broker to deliver it back";
  supportedPlugins = [mqttTransportPlugin];
  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: RoundTripConfig | undefined;
    result: RoundTripResult | undefined;
  }): string | undefined {
    return config?.topic;
  }

  config = new Versioned({ version: 1, schema: roundTripConfigSchema });
  result = new Versioned({ version: 1, schema: roundTripResultSchema });
  resultContract = roundTripResultContract;
  aggregatedResult = new VersionedAggregated({ version: 1, fields: roundTripAggregatedFields });

  async execute({
    config,
    client,
  }: {
    config: RoundTripConfig;
    client: MqttTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<RoundTripResult>> {
    const nonce = crypto.randomUUID();
    try {
      const response = await client.exec({
        action: "roundtrip",
        topic: `${config.topic.endsWith("/") ? config.topic.slice(0, -1) : config.topic}/${nonce}`,
        qos: Number(config.qos) as 0 | 1 | 2,
        payload: nonce,
        waitMs: config.waitMs,
      });
      if (response.action !== "roundtrip") throw new Error("Unexpected transport response");
      const { roundTrip } = response;
      return {
        result: {
          delivered: roundTrip.delivered,
          subscribed: roundTrip.subscribed,
          ...(roundTrip.roundTripMs === undefined ? {} : { roundTripMs: roundTrip.roundTripMs }),
        },
      };
    } catch (error) {
      return {
        result: { delivered: false, subscribed: false },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: RoundTripAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<RoundTripResult>;
  }): RoundTripAggregatedResult {
    const metadata = run.metadata;
    return {
      avgRoundTripMs: mergeAverage({ existing: existing?.avgRoundTripMs, value: metadata?.roundTripMs }),
      deliveredRate: mergeRate({ existing: existing?.deliveredRate, success: metadata?.delivered }),
    };
  }
}
