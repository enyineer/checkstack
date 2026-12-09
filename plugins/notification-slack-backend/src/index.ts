import { z } from "zod";
import {
  createBackendPlugin,
  configString,
  Versioned,
  type NotificationStrategy,
  type NotificationSendContext,
  type NotificationDeliveryResult,
  type NotificationSubject,
  markdownToSlackMrkdwn,
} from "@checkstack/backend-api";
import {
  notificationStrategyExtensionPoint,
  postJson,
  createWebhookFetch,
  validateWebhookUrl,
  type WebhookEgressOptions,
  IMPORTANCE_EMOJI,
  renderSubjectsAsMarkdown,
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

interface SlackBlockOptions {
  title: string;
  body?: string;
  importance: "info" | "warning" | "critical";
  action?: { label: string; url: string };
  subjects?: NotificationSubject[];
}

interface SlackPayload {
  text: string; // Fallback text for notifications
  blocks: Array<Record<string, unknown>>;
  attachments?: Array<{ color: string }>;
}

function buildSlackPayload(options: SlackBlockOptions): SlackPayload {
  const { title, body, importance, action, subjects } = options;


  // Attachment colors for importance-based accent: the Porcelain status
  // hexes. Info is neutral grey (Porcelain never colours info).
  const importanceColors: Record<string, string> = {
    info: "#575C64", // neutral (muted ink)
    warning: "#B56A00", // degraded
    critical: "#C42A1C", // down
  };

  const blocks: Array<Record<string, unknown>> = [
    // Header section with title
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `${IMPORTANCE_EMOJI[importance]} *${title}*`,
      },
    },
  ];

  // Body section (if provided)
  if (body) {
    const mrkdwnBody = markdownToSlackMrkdwn(body);
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: mrkdwnBody,
      },
    });
  }

  // Subjects section (if provided)
  if (subjects && subjects.length > 0) {
    blocks.push(
      { type: "divider" },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: renderSubjectsAsMarkdown({ subjects, linkStyle: "slack" }),
        },
      },
    );
  }

  // Action button (if provided)
  if (action?.url) {
    blocks.push({
      type: "actions",
      elements: [
        {
          type: "button",
          text: {
            type: "plain_text",
            text: action.label,
            emoji: true,
          },
          url: action.url,
          action_id: "notification_action",
        },
      ],
    });
  }

  return {
    text: `${IMPORTANCE_EMOJI[importance]} ${title}`, // Fallback for notifications
    blocks,
    attachments: [{ color: importanceColors[importance] }],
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
      const payload = buildSlackPayload({
        title: notification.title,
        body: notification.body,
        importance: notification.importance,
        action: notification.action,
        subjects: notification.subjects,
      });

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
  slackStrategy,
  createSlackStrategy,
};
/** @internal */
export type { SlackConfig, SlackUserConfig, SlackBlockOptions, SlackPayload };
