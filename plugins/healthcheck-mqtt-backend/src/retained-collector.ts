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
  healthResultString,
} from "@checkstack/healthcheck-common";
import { mqttTransportPlugin, type MqttTransportClient } from "./transport-client";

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

const retainedConfigSchema = z.object({
  topic: configString({ "x-templatable": true })
    .max(MAX_VALUE_CHARS)
    .describe("Topic to read, e.g. home/boiler/temperature")
    .meta({ title: "Topic" }),
  qos: qosField,
  waitMs: field
    .duration({
      label: "Wait for a message",
      description: "How long to wait for a retained message",
      storedAs: "ms",
      presets: ["2s", "3s", "10s", "30s"],
      min: "100ms",
      max: "2m",
      integer: true,
    })
    .default(3000),
});
export type RetainedConfig = z.infer<typeof retainedConfigSchema>;

const retainedResultSchema = healthResultSchema({
  received: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Message received",
    "x-chart-true-label": "received",
    "x-chart-false-label": "nothing",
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
  retained: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Retained message",
    "x-chart-true-label": "retained",
    "x-chart-false-label": "live",
    "x-anomaly-enabled": false,
  }).optional(),
  payload: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Message",
    "x-anomaly-enabled": false,
  }).optional(),
  value: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Value",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }).optional(),
  waitedMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Time to message",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": false,
  }),
});
export type RetainedResult = z.infer<typeof retainedResultSchema>;

const retainedAggregatedFields = {
  avgValue: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg value",
    "x-anomaly-enabled": false,
    "x-chart-priority": 10,
  }),
  receivedRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Message rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type RetainedAggregatedResult = InferAggregatedResult<typeof retainedAggregatedFields>;

export const retainedResultContract = defineCollectorResult({
  schema: retainedResultSchema,
  assertable: {
    received: { label: "Message received", symptom: "received no message", kind: "boolean" },
    subscribed: { label: "Subscription granted", symptom: "was not granted a subscription", kind: "boolean" },
    retained: { label: "Retained message", symptom: "has no retained message", kind: "boolean" },
    payload: { label: "Message", symptom: "received an unexpected payload", kind: "string" },
    value: { label: "Value", symptom: "had an unexpected value", kind: "number" },
    waitedMs: { label: "Time to message", symptom: "waited too long for a message", kind: "duration", unit: "ms" },
  },
  defaults: [{ field: "received", operator: "isTrue" }],
});

/**
 * Reads the value of a topic: a retained message arrives right after
 * subscribing. A topic with no message in the wait window is `received:
 * false`, a metric (never an error). A numeric payload is also exposed as
 * `value` so it can be charted and alerted on.
 */
export class RetainedCollector implements CollectorStrategy<
  MqttTransportClient,
  RetainedConfig,
  RetainedResult,
  typeof retainedAggregatedFields
> {
  id = "retained";
  label = "MQTT topic value";
  instanceNoun = { singular: "topic", plural: "topics" };
  description = "Read the retained (or next) message of a topic";
  supportedPlugins = [mqttTransportPlugin];
  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: RetainedConfig | undefined;
    result: RetainedResult | undefined;
  }): string | undefined {
    return config?.topic;
  }

  config = new Versioned({ version: 1, schema: retainedConfigSchema });
  result = new Versioned({ version: 1, schema: retainedResultSchema });
  resultContract = retainedResultContract;
  aggregatedResult = new VersionedAggregated({ version: 1, fields: retainedAggregatedFields });

  async execute({
    config,
    client,
  }: {
    config: RetainedConfig;
    client: MqttTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<RetainedResult>> {
    try {
      const response = await client.exec({
        action: "read",
        topic: config.topic,
        qos: Number(config.qos) as 0 | 1 | 2,
        waitMs: config.waitMs,
      });
      if (response.action !== "read") throw new Error("Unexpected transport response");
      const { read } = response;
      const numeric =
        read.payload !== undefined && read.payload.trim() !== "" ? Number(read.payload) : Number.NaN;
      return {
        result: {
          received: read.received,
          subscribed: read.subscribed,
          ...(read.retained === undefined ? {} : { retained: read.retained }),
          ...(read.payload === undefined ? {} : { payload: read.payload }),
          ...(Number.isFinite(numeric) ? { value: numeric } : {}),
          waitedMs: read.waitedMs,
        },
      };
    } catch (error) {
      return {
        result: { received: false, subscribed: false, waitedMs: 0 },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: RetainedAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<RetainedResult>;
  }): RetainedAggregatedResult {
    const metadata = run.metadata;
    return {
      avgValue: mergeAverage({ existing: existing?.avgValue, value: metadata?.value }),
      receivedRate: mergeRate({ existing: existing?.receivedRate, success: metadata?.received }),
    };
  }
}
