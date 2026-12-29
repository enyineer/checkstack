import { z } from "zod";
import {
  defineCollectorResult,
  extractErrorMessage,
  field,
  Versioned,
  configString,
  configBoolean,
} from "@checkstack/common";
import { MAX_IDENTIFIER_CHARS } from "@checkstack/backend-api";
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
  mailRoundTripTransportPlugin,
  type MailRoundTripClient,
} from "./transport-client";

const deliveryConfigSchema = z.object({
  subjectPrefix: configString({})
    .max(MAX_IDENTIFIER_CHARS)
    .default("Checkstack probe")
    .describe("Start of the probe subject; a unique token is added on every run")
    .meta({ title: "Subject prefix" }),
  maxWaitMs: field
    .duration({
      label: "Wait for delivery",
      description: "How long to wait for the mail to arrive. Keep it below the check timeout, which also covers sending and signing in.",
      storedAs: "ms",
      presets: ["30s", "1m", "5m", "10m"],
      min: "1s",
      max: "10m",
      integer: true,
    })
    .default(60_000),
  pollIntervalMs: field
    .duration({
      label: "Check every",
      description: "How often to look in the mailbox",
      storedAs: "ms",
      presets: ["1s", "2s", "5s", "10s"],
      min: "250ms",
      max: "1m",
      integer: true,
    })
    .default(2000),
  deleteProbe: configBoolean({})
    .default(true)
    .describe("Delete the probe mail from the mailbox once it arrived")
    .meta({ title: "Delete the probe mail" }),
});
export type DeliveryConfig = z.infer<typeof deliveryConfigSchema>;

const LATENCY = {
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
  "x-anomaly-sensitivity": 2,
  "x-anomaly-confirmation-window": 3,
  "x-anomaly-min-absolute-delta": 500,
  "x-anomaly-min-relative-delta": 0.5,
} as const;

const deliveryResultSchema = healthResultSchema({
  delivered: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Delivered",
    "x-chart-true-label": "delivered",
    "x-chart-false-label": "not delivered",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  accepted: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Accepted for delivery",
    "x-chart-true-label": "accepted",
    "x-chart-false-label": "refused",
    "x-anomaly-enabled": false,
  }),
  smtpCode: healthResultNumber({ "x-chart-label": "Sending server code" }).optional(),
  smtpMessage: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Sending server answer",
    "x-anomaly-enabled": false,
  }).optional(),
  receiveLoginOk: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Mailbox sign-in",
    "x-chart-true-label": "accepted",
    "x-chart-false-label": "not signed in",
    "x-anomaly-enabled": false,
  }),
  sendMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Send time",
    "x-chart-unit": "ms",
    "x-chart-priority": 11,
    ...LATENCY,
  }).optional(),
  deliveryMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Delivery time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }).optional(),
});
export type DeliveryResult = z.infer<typeof deliveryResultSchema>;

const deliveryAggregatedFields = {
  avgDeliveryMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg delivery time",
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
export type DeliveryAggregatedResult = InferAggregatedResult<typeof deliveryAggregatedFields>;

export const deliveryResultContract = defineCollectorResult({
  schema: deliveryResultSchema,
  assertable: {
    delivered: { label: "Delivered", symptom: "was not delivered", kind: "boolean" },
    accepted: { label: "Accepted for delivery", symptom: "was not accepted for delivery", kind: "boolean" },
    smtpCode: { label: "Sending server code", symptom: "got an unexpected reply code", kind: "number" },
    smtpMessage: { label: "Sending server answer", symptom: "got an unexpected reply", kind: "string" },
    receiveLoginOk: { label: "Mailbox sign-in", symptom: "could not sign in to the receiving mailbox", kind: "boolean" },
    sendMs: { label: "Send time", symptom: "took too long to send", kind: "duration", unit: "ms" },
    deliveryMs: { label: "Delivery time", symptom: "took too long to deliver", kind: "duration", unit: "ms" },
  },
  defaults: [{ field: "delivered", operator: "isTrue" }],
});

/**
 * Sends a probe mail and waits for it in the mailbox. A refused message (550),
 * a refused login (535) and a mail that does not arrive in time are the
 * servers' answers, so they are metrics (`accepted`, `receiveLoginOk`,
 * `delivered`); only an unreachable server or a timeout is an error.
 */
export class DeliveryCollector implements CollectorStrategy<
  MailRoundTripClient,
  DeliveryConfig,
  DeliveryResult,
  typeof deliveryAggregatedFields
> {
  id = "delivery";
  label = "Mail delivery";
  instanceNoun = { singular: "delivery", plural: "deliveries" };
  description = "Send a probe mail and measure how long it takes to arrive";
  supportedPlugins = [mailRoundTripTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: deliveryConfigSchema });
  result = new Versioned({ version: 1, schema: deliveryResultSchema });
  resultContract = deliveryResultContract;
  aggregatedResult = new VersionedAggregated({ version: 1, fields: deliveryAggregatedFields });

  async execute({
    config,
    client,
  }: {
    config: DeliveryConfig;
    client: MailRoundTripClient;
    pluginId: string;
  }): Promise<CollectorResult<DeliveryResult>> {
    try {
      const outcome = await client.exec({
        action: "roundtrip",
        subject: `${config.subjectPrefix} ${crypto.randomUUID()}`,
        maxWaitMs: config.maxWaitMs,
        pollIntervalMs: config.pollIntervalMs,
        deleteProbe: config.deleteProbe,
      });
      return {
        result: {
          delivered: outcome.delivered,
          accepted: outcome.accepted,
          ...(outcome.smtpCode === undefined ? {} : { smtpCode: outcome.smtpCode }),
          ...(outcome.smtpMessage === undefined ? {} : { smtpMessage: outcome.smtpMessage }),
          receiveLoginOk: outcome.receiveLoginOk,
          ...(outcome.sendMs === undefined ? {} : { sendMs: outcome.sendMs }),
          ...(outcome.deliveryMs === undefined ? {} : { deliveryMs: outcome.deliveryMs }),
        },
      };
    } catch (error) {
      return {
        result: { delivered: false, accepted: false, receiveLoginOk: false },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: DeliveryAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<DeliveryResult>;
  }): DeliveryAggregatedResult {
    const metadata = run.metadata;
    return {
      avgDeliveryMs: mergeAverage({ existing: existing?.avgDeliveryMs, value: metadata?.deliveryMs }),
      deliveredRate: mergeRate({ existing: existing?.deliveredRate, success: metadata?.delivered }),
    };
  }
}
