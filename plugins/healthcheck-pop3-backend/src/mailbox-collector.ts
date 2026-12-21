import { z } from "zod";
import { defineCollectorResult, extractErrorMessage } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  VersionedAggregated,
  aggregatedAverage,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import { healthResultNumber, healthResultSchema } from "@checkstack/healthcheck-common";
import { pop3TransportPlugin, type Pop3TransportClient } from "./transport-client";

const mailboxConfigSchema = z.object({});
export type MailboxConfig = z.infer<typeof mailboxConfigSchema>;

const mailboxResultSchema = healthResultSchema({
  messages: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Messages",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }).optional(),
  sizeBytes: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Mailbox size",
    "x-chart-unit": "bytes",
    "x-chart-priority": 11,
    "x-anomaly-enabled": false,
  }).optional(),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "STAT time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
});
export type MailboxResult = z.infer<typeof mailboxResultSchema>;

const mailboxAggregatedFields = {
  avgResponseTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg STAT time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  avgMessages: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg messages",
    "x-anomaly-enabled": false,
    "x-chart-priority": 20,
  }),
};
export type MailboxAggregatedResult = InferAggregatedResult<typeof mailboxAggregatedFields>;

export const mailboxResultContract = defineCollectorResult({
  schema: mailboxResultSchema,
  assertable: {
    messages: { label: "Messages", symptom: "has an unexpected number of messages", kind: "number" },
    sizeBytes: { label: "Mailbox size", symptom: "has an unexpected size", kind: "bytes", unit: "bytes" },
    responseTimeMs: { label: "STAT time", symptom: "took too long to read the mailbox", kind: "duration", unit: "ms" },
  },
  defaults: [],
});

/**
 * Reads the maildrop totals (STAT). An empty maildrop (0 messages) is a
 * completed command: the count is the metric you assert on.
 */
export class MailboxCollector implements CollectorStrategy<
  Pop3TransportClient,
  MailboxConfig,
  MailboxResult,
  typeof mailboxAggregatedFields
> {
  id = "mailbox";
  label = "POP3 mailbox";
  instanceNoun = { singular: "mailbox", plural: "mailboxes" };
  description = "Message count and size of the maildrop";
  supportedPlugins = [pop3TransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: mailboxConfigSchema });
  result = new Versioned({ version: 1, schema: mailboxResultSchema });
  resultContract = mailboxResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: mailboxAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: MailboxConfig;
    client: Pop3TransportClient;
    pluginId: string;
  }): Promise<CollectorResult<MailboxResult>> {
    const started = performance.now();
    try {
      const response = await client.exec({ action: "mailbox" });
      if (response.action !== "mailbox") throw new Error("Unexpected transport response");
      return {
        result: {
          messages: response.mailbox.messages,
          sizeBytes: response.mailbox.sizeBytes,
          responseTimeMs: Math.round(performance.now() - started),
        },
      };
    } catch (error) {
      return {
        result: { responseTimeMs: Math.round(performance.now() - started) },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: MailboxAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<MailboxResult>;
  }): MailboxAggregatedResult {
    const metadata = run.metadata;
    return {
      avgResponseTimeMs: mergeAverage({
        existing: existing?.avgResponseTimeMs,
        value: metadata?.responseTimeMs,
      }),
      avgMessages: mergeAverage({
        existing: existing?.avgMessages,
        value: metadata?.messages,
      }),
    };
  }
}
