import { z } from "zod";
import {
  defineCollectorResult,
  extractErrorMessage,
  Versioned,
  configString,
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
  smtpTransportPlugin,
  type SmtpTransportClient,
} from "./transport-client";

const recipientConfigSchema = z.object({
  from: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .default("probe@checkstack.local")
    .describe("Sender address offered in MAIL FROM")
    .meta({ title: "Sender address" }),
  to: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .describe(
      "Recipient address offered in RCPT TO, e.g. postmaster@example.com. Nothing is delivered: the transaction is reset before DATA.",
    )
    .meta({ title: "Recipient address" }),
});

export type RecipientConfig = z.infer<typeof recipientConfigSchema>;

const recipientResultSchema = healthResultSchema({
  rcptAccepted: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Recipient accepted",
    "x-chart-true-label": "accepted",
    "x-chart-false-label": "refused",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  mailFromCode: healthResultNumber({ "x-chart-label": "MAIL FROM code" }).optional(),
  rcptCode: healthResultNumber({ "x-chart-label": "RCPT TO code" }).optional(),
  rcptMessage: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "RCPT TO reply",
    "x-anomaly-enabled": false,
  }).optional(),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Envelope time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
});

export type RecipientResult = z.infer<typeof recipientResultSchema>;

const recipientAggregatedFields = {
  avgResponseTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg envelope time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  acceptRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Recipient accept rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};

export type RecipientAggregatedResult = InferAggregatedResult<
  typeof recipientAggregatedFields
>;

export const recipientResultContract = defineCollectorResult({
  schema: recipientResultSchema,
  assertable: {
    rcptAccepted: { label: "Recipient accepted", symptom: "did not accept the recipient", kind: "boolean" },
    mailFromCode: { label: "MAIL FROM code", symptom: "got an unexpected MAIL FROM reply", kind: "number" },
    rcptCode: { label: "RCPT TO code", symptom: "got an unexpected RCPT TO reply", kind: "number" },
    rcptMessage: { label: "RCPT TO reply", symptom: "got an unexpected RCPT TO reply", kind: "string" },
    responseTimeMs: { label: "Envelope time", symptom: "responded too slowly", kind: "duration", unit: "ms" },
  },
  defaults: [{ field: "rcptAccepted", operator: "isTrue" }],
});

/**
 * Asks the server whether it would accept mail for a recipient (MAIL FROM,
 * RCPT TO, then RSET). No message is sent. A 550 refusal is the server's
 * answer, so it is a metric, never an error.
 */
export class RecipientCollector implements CollectorStrategy<
  SmtpTransportClient,
  RecipientConfig,
  RecipientResult,
  typeof recipientAggregatedFields
> {
  id = "recipient";
  label = "SMTP recipient check";
  instanceNoun = { singular: "recipient", plural: "recipients" };
  description =
    "Check whether the server accepts mail for a recipient, without sending a message";

  supportedPlugins = [smtpTransportPlugin];
  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: RecipientConfig | undefined;
    result: RecipientResult | undefined;
  }): string | undefined {
    return config?.to;
  }

  config = new Versioned({ version: 1, schema: recipientConfigSchema });
  result = new Versioned({ version: 1, schema: recipientResultSchema });
  resultContract = recipientResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: recipientAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: RecipientConfig;
    client: SmtpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<RecipientResult>> {
    const started = performance.now();
    try {
      const response = await client.exec({
        action: "envelope",
        from: config.from,
        to: config.to,
      });
      if (response.action !== "envelope") {
        throw new Error("Unexpected transport response");
      }
      const { envelope } = response;
      return {
        result: {
          rcptAccepted:
            envelope.rcptCode !== undefined &&
            envelope.rcptCode >= 200 &&
            envelope.rcptCode < 300,
          mailFromCode: envelope.mailFromCode,
          ...(envelope.rcptCode === undefined ? {} : { rcptCode: envelope.rcptCode }),
          ...(envelope.rcptMessage === undefined
            ? {}
            : { rcptMessage: envelope.rcptMessage }),
          responseTimeMs: Math.round(performance.now() - started),
        },
      };
    } catch (error) {
      return {
        result: {
          rcptAccepted: false,
          responseTimeMs: Math.round(performance.now() - started),
        },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: RecipientAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<RecipientResult>;
  }): RecipientAggregatedResult {
    const metadata = run.metadata;
    return {
      avgResponseTimeMs: mergeAverage({
        existing: existing?.avgResponseTimeMs,
        value: metadata?.responseTimeMs,
      }),
      acceptRate: mergeRate({
        existing: existing?.acceptRate,
        success: metadata?.rcptAccepted,
      }),
    };
  }
}
