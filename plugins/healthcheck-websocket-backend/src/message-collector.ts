import { z } from "zod";
import { defineCollectorResult, extractErrorMessage, field } from "@checkstack/common";
import {
  Versioned,
  configString,
  MAX_VALUE_CHARS,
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
  webSocketTransportPlugin,
  type WebSocketTransportClient,
} from "./transport-client";

const LATENCY = {
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
  "x-anomaly-sensitivity": 2,
  "x-anomaly-confirmation-window": 3,
  "x-anomaly-min-absolute-delta": 50,
  "x-anomaly-min-relative-delta": 0.5,
} as const;

const waitMsField = ({ fallback }: { fallback: number }) =>
  field
    .duration({
      label: "Wait",
      description: "How long to wait",
      storedAs: "ms",
      presets: ["1s", "3s", "5s", "10s", "30s"],
      min: "100ms",
      max: "2m",
      integer: true,
    })
    .default(fallback);

const messageConfigSchema = z.object({
  send: configString({ "x-templatable": true })
    .max(MAX_VALUE_CHARS)
    .optional()
    .describe(
      "Text message to send. Leave empty to only wait for a message the server sends on its own (a greeting). Supports templating.",
    )
    .meta({ title: "Message to send" }),
  waitMs: waitMsField({ fallback: 5000 }),
});
export type MessageConfig = z.infer<typeof messageConfigSchema>;

const messageResultSchema = healthResultSchema({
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
  message: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Message",
    "x-anomaly-enabled": false,
  }).optional(),
  messageBytes: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Message size",
    "x-chart-unit": "bytes",
    "x-anomaly-enabled": false,
  }).optional(),
  firstMessageMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Time to first message",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }).optional(),
  closeCode: healthResultNumber({ "x-chart-label": "Close code" }).optional(),
});
export type MessageResult = z.infer<typeof messageResultSchema>;

const messageAggregatedFields = {
  avgFirstMessageMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg time to first message",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }),
  receivedRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Reply rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type MessageAggregatedResult = InferAggregatedResult<typeof messageAggregatedFields>;

export const messageResultContract = defineCollectorResult({
  schema: messageResultSchema,
  assertable: {
    received: { label: "Message received", symptom: "received no message", kind: "boolean" },
    message: { label: "Message", symptom: "received an unexpected message", kind: "string" },
    messageBytes: { label: "Message size", symptom: "received an unexpected message size", kind: "bytes", unit: "bytes" },
    firstMessageMs: { label: "Time to first message", symptom: "took too long to receive the first message", kind: "duration", unit: "ms" },
    closeCode: { label: "Close code", symptom: "closed with an unexpected code", kind: "number" },
  },
  defaults: [{ field: "received", operator: "isTrue" }],
});

/**
 * Optionally sends a message, then waits for the first message from the
 * server. Check the reply with a "message contains / matches" rule. No
 * reply within the wait is `received: false`, a metric; only a connection
 * that cannot be used at all is an error.
 */
export class MessageCollector implements CollectorStrategy<
  WebSocketTransportClient,
  MessageConfig,
  MessageResult,
  typeof messageAggregatedFields
> {
  id = "message";
  label = "WebSocket message";
  instanceNoun = { singular: "message", plural: "messages" };
  description = "Send a message (optional) and check the first message that comes back";
  supportedPlugins = [webSocketTransportPlugin];
  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: MessageConfig | undefined;
    result: MessageResult | undefined;
  }): string | undefined {
    return config?.send?.slice(0, 40);
  }

  config = new Versioned({ version: 1, schema: messageConfigSchema });
  result = new Versioned({ version: 1, schema: messageResultSchema });
  resultContract = messageResultContract;
  aggregatedResult = new VersionedAggregated({ version: 1, fields: messageAggregatedFields });

  async execute({
    config,
    client,
  }: {
    config: MessageConfig;
    client: WebSocketTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<MessageResult>> {
    try {
      const response = await client.exec({
        action: "message",
        send: config.send === undefined || config.send === "" ? undefined : config.send,
        waitMs: config.waitMs,
      });
      if (response.action !== "message") throw new Error("Unexpected transport response");
      const { message } = response;
      return {
        result: {
          received: message.received,
          ...(message.message === undefined ? {} : { message: message.message }),
          ...(message.messageBytes === undefined ? {} : { messageBytes: message.messageBytes }),
          ...(message.firstMessageMs === undefined ? {} : { firstMessageMs: message.firstMessageMs }),
          ...(message.closeCode === undefined ? {} : { closeCode: message.closeCode }),
        },
      };
    } catch (error) {
      return { result: { received: false }, error: extractErrorMessage(error) };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: MessageAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<MessageResult>;
  }): MessageAggregatedResult {
    const metadata = run.metadata;
    return {
      avgFirstMessageMs: mergeAverage({
        existing: existing?.avgFirstMessageMs,
        value: metadata?.firstMessageMs,
      }),
      receivedRate: mergeRate({ existing: existing?.receivedRate, success: metadata?.received }),
    };
  }
}
