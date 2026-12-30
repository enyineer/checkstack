import { z } from "zod";
import {
  defineCollectorResult,
  extractErrorMessage,
  field,
  Versioned,
  configString,
  configBoolean,
} from "@checkstack/common";
import { MAX_IDENTIFIER_CHARS, MAX_VALUE_CHARS } from "@checkstack/backend-api";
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
import { imapTransportPlugin, type ImapTransportClient } from "./transport-client";

const mailboxConfigSchema = z.object({
  mailbox: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .default("INBOX")
    .describe("Mailbox (folder) to read, e.g. INBOX"),
  from: configString({ "x-templatable": true })
    .max(MAX_VALUE_CHARS)
    .optional()
    .describe("Only count messages whose sender contains this text")
    .meta({ title: "Sender contains" }),
  subject: configString({ "x-templatable": true })
    .max(MAX_VALUE_CHARS)
    .optional()
    .describe("Only count messages whose subject contains this text")
    .meta({ title: "Subject contains" }),
  unseenOnly: configBoolean({})
    .default(false)
    .describe("Only count messages that are not marked as read")
    .meta({ title: "Unread only" }),
  maxAgeMinutes: field
    .duration({
      label: "Arrived within",
      description: "Only count messages that arrived within this long ago",
      storedAs: "min",
      presets: ["5m", "1h", "1d", "7d"],
      min: "1m",
      max: "365d",
      integer: true,
    })
    .optional(),
});
export type MailboxConfig = z.infer<typeof mailboxConfigSchema>;

const mailboxResultSchema = healthResultSchema({
  mailboxExists: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Mailbox exists",
    "x-chart-true-label": "exists",
    "x-chart-false-label": "missing",
    "x-chart-priority": 30,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  messages: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Messages",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }).optional(),
  unseen: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Unread messages",
    "x-chart-priority": 11,
    "x-anomaly-enabled": false,
  }).optional(),
  searchRefused: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Search refused",
    "x-chart-true-label": "refused",
    "x-chart-false-label": "answered",
    "x-chart-priority": 14,
    "x-anomaly-enabled": false,
  }).optional(),
  matchingCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Matching messages",
    "x-chart-priority": 12,
    "x-anomaly-enabled": false,
  }).optional(),
  newestMatchAgeSeconds: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Newest match age",
    "x-chart-unit": "s",
    "x-chart-priority": 13,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }).optional(),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Read time",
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
    "x-chart-label": "Avg read time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  existsRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Mailbox found rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type MailboxAggregatedResult = InferAggregatedResult<typeof mailboxAggregatedFields>;

export const mailboxResultContract = defineCollectorResult({
  schema: mailboxResultSchema,
  assertable: {
    mailboxExists: { label: "Mailbox exists", symptom: "has no such mailbox", kind: "boolean" },
    messages: { label: "Messages", symptom: "has an unexpected number of messages", kind: "number" },
    unseen: { label: "Unread messages", symptom: "has an unexpected number of unread messages", kind: "number" },
    searchRefused: { label: "Search refused", symptom: "refused to search the mailbox", kind: "boolean" },
    matchingCount: { label: "Matching messages", symptom: "has an unexpected number of matching messages", kind: "number" },
    newestMatchAgeSeconds: { label: "Newest match age", symptom: "has no recent matching message", kind: "duration", unit: "s" },
    responseTimeMs: { label: "Read time", symptom: "took too long to read the mailbox", kind: "duration", unit: "ms" },
  },
  defaults: [{ field: "mailboxExists", operator: "isTrue" }],
});

/**
 * Reads a mailbox's message count and, with filters, how many messages match
 * and how old the newest one is. An empty mailbox, zero matches and a missing
 * mailbox are the server's answers (metrics); only a dropped connection or a
 * timeout is an error.
 */
export class MailboxCollector implements CollectorStrategy<
  ImapTransportClient,
  MailboxConfig,
  MailboxResult,
  typeof mailboxAggregatedFields
> {
  id = "mailbox";
  label = "IMAP mailbox";
  instanceNoun = { singular: "mailbox", plural: "mailboxes" };
  description = "Message count and matching messages in a mailbox";
  supportedPlugins = [imapTransportPlugin];
  allowMultiple = true;

  describeInstance({
    config,
  }: {
    config: MailboxConfig | undefined;
    result: MailboxResult | undefined;
  }): string | undefined {
    return config?.mailbox;
  }

  config = new Versioned({ version: 1, schema: mailboxConfigSchema });
  result = new Versioned({ version: 1, schema: mailboxResultSchema });
  resultContract = mailboxResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: mailboxAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: MailboxConfig;
    client: ImapTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<MailboxResult>> {
    const started = performance.now();
    const hasFilter =
      config.from !== undefined ||
      config.subject !== undefined ||
      config.unseenOnly ||
      config.maxAgeMinutes !== undefined;
    try {
      const response = await client.exec({
        action: "mailbox",
        path: config.mailbox,
        filter: hasFilter
          ? {
              ...(config.from === undefined ? {} : { from: config.from }),
              ...(config.subject === undefined ? {} : { subject: config.subject }),
              unseenOnly: config.unseenOnly,
              ...(config.maxAgeMinutes === undefined
                ? {}
                : { maxAgeMinutes: config.maxAgeMinutes }),
            }
          : undefined,
      });
      if (response.action !== "mailbox") throw new Error("Unexpected transport response");
      const { mailbox } = response;
      return {
        result: {
          mailboxExists: mailbox.mailboxExists,
          ...(mailbox.messages === undefined ? {} : { messages: mailbox.messages }),
          ...(mailbox.unseen === undefined ? {} : { unseen: mailbox.unseen }),
          ...(mailbox.searchRefused ? { searchRefused: true } : {}),
          ...(mailbox.matchingCount === undefined ? {} : { matchingCount: mailbox.matchingCount }),
          ...(mailbox.newestMatchAgeSeconds === undefined
            ? {}
            : { newestMatchAgeSeconds: mailbox.newestMatchAgeSeconds }),
          responseTimeMs: Math.round(performance.now() - started),
        },
      };
    } catch (error) {
      return {
        result: {
          mailboxExists: false,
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
    existing: MailboxAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<MailboxResult>;
  }): MailboxAggregatedResult {
    const metadata = run.metadata;
    return {
      avgResponseTimeMs: mergeAverage({
        existing: existing?.avgResponseTimeMs,
        value: metadata?.responseTimeMs,
      }),
      existsRate: mergeRate({
        existing: existing?.existsRate,
        success: metadata?.mailboxExists,
      }),
    };
  }
}
