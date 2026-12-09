import { z } from "zod";
import {
  createBackendPlugin,
  configString,
  Versioned,
  type NotificationStrategy,
  type NotificationSendContext,
  type NotificationDeliveryResult,
  type NotificationPayload,
  markdownToSlackMrkdwn,
} from "@checkstack/backend-api";
import {
  notificationStrategyExtensionPoint,
  postJson,
  createWebhookFetch,
  validateWebhookUrl,
  type WebhookEgressOptions,
  SUBJECT_STATUS_EMOJI,
  escapeSlackText,
  omittedSubjectCount,
  stripUnsafeMarkdownLinks,
  toRichNotification,
  truncateText,
  type RichNotification,
} from "@checkstack/notification-backend";
import { pluginMetadata } from "./plugin-metadata";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Slack strategy.
 * Optional - no admin config required since users provide their own webhooks.
 */
const slackConfigSchemaV1 = z.object({});

type SlackConfig = z.infer<typeof slackConfigSchemaV1>;

/**
 * User configuration for Slack - users provide their webhook URL.
 */
const slackUserConfigSchema = z.object({
  webhookUrl: configString({})
    .url()
    .max(2048)
    .describe("Slack incoming webhook URL"),
});

type SlackUserConfig = z.infer<typeof slackUserConfigSchema>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
## Slack Notifications

Slack notifications are delivered via incoming webhooks that users configure individually.
Each user provides their own webhook URL in their notification settings.

No admin configuration is required for this strategy.
`.trim();

const userInstructions = `
## Create a Slack Incoming Webhook

1. Go to [Slack API Apps](https://api.slack.com/apps) and create a new app (or select existing)
2. Under **Features**, click **Incoming Webhooks** and toggle it **On**
3. Click **Add New Webhook to Workspace**
4. Select a channel where you want to receive notifications
5. Copy the **Webhook URL** and paste it in the field above

> **Tip**: You can create webhooks for private channels or your own DM channel for personal notifications.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Slack Block Kit Builder
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

type SlackBlock = Record<string, unknown>;

interface SlackPayload {
  /** Fallback text for push notifications and clients without Block Kit. */
  text: string;
  /**
   * The message lives in ONE attachment so its colour bar (severity) wraps the
   * Block Kit content; top-level blocks cannot be coloured.
   */
  attachments: Array<{ color: string; blocks: SlackBlock[] }>;
}

/** Slack's documented Block Kit limits. */
const SLACK_LIMITS = {
  header: 150,
  sectionText: 3000,
  fieldText: 2000,
  fieldsPerSection: 10,
  buttonText: 75,
  buttonUrl: 3000,
  blocks: 50,
  fallbackText: 3000,
} as const;

// Attachment colors for importance-based accent: the Porcelain status
// hexes. Info is neutral grey (Porcelain never colours info).
const SEVERITY_COLORS = {
  info: "#575C64", // neutral (muted ink)
  warning: "#B56A00", // degraded
  critical: "#C42A1C", // down
} as const;

/** Markdown body to Slack mrkdwn with mentions, links and entities neutralized. */
function bodyToMrkdwn({ markdown }: { markdown: string }): string {
  // 1. Non-web links become plain labels. 2. `& < >` become entities, so an
  // authored `<!channel>` / `<@U123>` is literal text. 3. Only THEN convert
  // markdown, whose `[t](u)` -> `<u|t>` is the one place real angle brackets
  // are allowed to appear.
  return markdownToSlackMrkdwn(
    escapeSlackText({ text: stripUnsafeMarkdownLinks({ markdown }) }),
  );
}

function subjectsMrkdwn({
  subjects,
  omitted,
}: {
  subjects: RichNotification["subjects"];
  omitted: number;
}): string {
  const lines: string[] = [];
  let used = 0;
  let shown = 0;
  for (const subject of subjects) {
    const emoji = subject.status ? SUBJECT_STATUS_EMOJI[subject.status] : "•";
    const name = escapeSlackText({ text: subject.name });
    const line = subject.url
      ? `${emoji} <${subject.url}|${name}>`
      : `${emoji} ${name}`;
    if (used + line.length + 1 > SLACK_LIMITS.sectionText - 40) break;
    lines.push(line);
    used += line.length + 1;
    shown += 1;
  }
  const hidden = subjects.length - shown + omitted;
  if (hidden > 0) lines.push(`_+${hidden} more_`);
  return `*Affected*\n${lines.join("\n")}`;
}

/**
 * Build the Slack Block Kit message: a header, the body, key/value fields, the
 * affected list, an image, a context line (severity, source, event time) and a
 * link button, wrapped in a severity-coloured attachment, with a plain
 * fallback `text`. Untrusted text is entity-escaped so it can never ping a
 * channel or forge a link, and Slack's block limits are enforced.
 */
function buildSlackPayload({
  notification,
  now,
}: {
  notification: NotificationPayload;
  now?: Date;
}): SlackPayload {
  const rich = toRichNotification({ notification, now });
  const blocks: SlackBlock[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: truncateText({
          text: `${rich.emoji} ${rich.title}`,
          max: SLACK_LIMITS.header,
        }),
        emoji: true,
      },
    },
  ];

  if (rich.body) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: truncateText({
          text: bodyToMrkdwn({ markdown: rich.body }),
          max: SLACK_LIMITS.sectionText,
        }),
      },
    });
  }

  for (
    let i = 0;
    i < rich.fields.length;
    i += SLACK_LIMITS.fieldsPerSection
  ) {
    blocks.push({
      type: "section",
      fields: rich.fields.slice(i, i + SLACK_LIMITS.fieldsPerSection).map((f) => ({
        type: "mrkdwn",
        text: truncateText({
          text: `*${escapeSlackText({ text: f.name })}*\n${escapeSlackText({ text: f.value })}`,
          max: SLACK_LIMITS.fieldText,
        }),
      })),
    });
  }

  if (rich.subjects.length > 0) {
    blocks.push(
      { type: "divider" },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: subjectsMrkdwn({
            subjects: rich.subjects,
            omitted: omittedSubjectCount({ notification }),
          }),
        },
      },
    );
  }

  if (rich.imageUrl) {
    blocks.push({
      type: "image",
      image_url: rich.imageUrl,
      alt_text: truncateText({ text: rich.title, max: 2000 }),
    });
  }

  // Context line: severity, source and the event time as a Slack date token
  // (rendered in each reader's own timezone; the text after `|` is the fallback).
  const unix = Math.floor(rich.timestamp.getTime() / 1000);
  const contextParts = [
    rich.severityLabel,
    ...(rich.source ? [escapeSlackText({ text: rich.source })] : []),
    `<!date^${unix}^{date_short_pretty} {time}|${rich.timestamp.toISOString()}>`,
  ];
  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: contextParts.join(" · ") }],
  });

  if (rich.link && rich.link.url.length <= SLACK_LIMITS.buttonUrl) {
    blocks.push({
      type: "actions",
      elements: [
        {
          type: "button",
          text: {
            type: "plain_text",
            text: truncateText({
              text: rich.link.label,
              max: SLACK_LIMITS.buttonText,
            }),
            emoji: true,
          },
          url: rich.link.url,
          action_id: "notification_action",
          ...(rich.severity === "critical" ? { style: "danger" } : {}),
        },
      ],
    });
  }

  return {
    text: truncateText({
      text: escapeSlackText({ text: `${rich.emoji} ${rich.title}` }),
      max: SLACK_LIMITS.fallbackText,
    }),
    attachments: [
      {
        color: SEVERITY_COLORS[rich.severity],
        blocks: blocks.slice(0, SLACK_LIMITS.blocks),
      },
    ],
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Slack Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Slack notification strategy using incoming webhooks.
 *
 * `egress` is a test seam: production passes nothing (real DNS + the pinned
 * transport); tests inject a DNS / `fetch` stub so they never touch the network.
 */
function createSlackStrategy({
  egress = {},
}: {
  egress?: WebhookEgressOptions;
} = {}): NotificationStrategy<SlackConfig, SlackUserConfig> {
  return {
    id: "slack",
    displayName: "Slack",
    description: "Send notifications via Slack incoming webhooks",
    icon: "Hash",

    config: new Versioned({
      version: 1,
      schema: slackConfigSchemaV1,
    }),

    // User-config resolution - users enter their webhook URL
    contactResolution: { type: "user-config", field: "webhookUrl" },

    userConfig: new Versioned({
      version: 1,
      schema: slackUserConfigSchema,
    }),

    adminInstructions,
    userInstructions,

    async send(
      context: NotificationSendContext<SlackConfig, SlackUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, notification, logger } = context;

      if (!userConfig?.webhookUrl) {
        return {
          success: false,
          error: "User has not configured their Slack webhook URL",
        };
      }

      // SSRF guard: the webhook URL is user-supplied. Reject it up front if it
      // resolves to an internal/reserved address, and refuse redirects below so a
      // receiver cannot 3xx us at an internal host past this pre-flight.
      const validation = await validateWebhookUrl({
        url: userConfig.webhookUrl,
        lookupFn: egress.lookupFn,
      });
      if (!validation.ok) {
        logger.warn(
          `Blocked Slack delivery to ${userConfig.webhookUrl}: ${validation.error}`,
        );
        return { success: false, error: validation.error };
      }

      // Build the Slack payload
      const payload = buildSlackPayload({ notification });

      // Send to Slack webhook
      const result = await postJson({
        url: userConfig.webhookUrl,
        body: payload,
        // Pinned to the validated IP (no DNS-rebind window) and fails closed on
        // any 3xx, so a receiver cannot redirect us at an internal host.
        fetchImpl: createWebhookFetch({ logger, ...egress }),
        serviceName: "Slack",
        logger,
      });
      return result.ok
        ? { success: true }
        : { success: false, error: result.error };
    },
  };
}

const slackStrategy = createSlackStrategy();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Get the notification strategy extension point
    const extensionPoint = env.getExtensionPoint(
      notificationStrategyExtensionPoint,
    );

    // Register the Slack strategy with our plugin metadata
    extensionPoint.addStrategy(slackStrategy, pluginMetadata);
  },
});

/**
 * Internal exports for the package's own unit tests. Not part of the plugin's
 * public API surface.
 * @internal
 */
export {
  slackConfigSchemaV1,
  slackUserConfigSchema,
  buildSlackPayload,
  SLACK_LIMITS,
  slackStrategy,
  createSlackStrategy,
};
/** @internal */
export type { SlackConfig, SlackUserConfig, SlackPayload };
