import {
  createWebhookFetch,
  notificationStrategyExtensionPoint,
  omittedSubjectCount,
  postJson,
  stripUnsafeMarkdownLinks,
  toRichNotification,
  truncateText,
  type NotificationDeliveryResult,
  type NotificationDigestSendContext,
  type NotificationPayload,
  type NotificationSendContext,
  type NotificationStrategy,
  type RichNotification,
  type WebhookEgressOptions,
  urlHostForLog,
  validateWebhookUrl,
} from "@checkstack/notification-backend-api";
import { SUBJECT_STATUS_EMOJI } from "@checkstack/notification-common";
import { z } from "zod";
import {
  defineForm,
  field,
  configString,
  Versioned,
  secret,
} from "@checkstack/common";
import { createBackendPlugin } from "@checkstack/backend-api";
import { escapeSlackText, markdownToSlackMrkdwn, slackMessageFormat } from "./format";
import { pluginMetadata } from "./plugin-metadata";
import {
  slackInteractionHandler,
  SLACK_ACK_ACTION_ID,
} from "./interactions";
import { buildSlackDigestPayload } from "./digest";
import {
  callSlackApi,
  listSlackChannels,
  slackChannelOptions,
  SLACK_THREAD_GONE_ERRORS,
} from "./bot-api";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Slack strategy. Everything is optional: users bring
 * their own incoming webhook, and each extra unlocks one feature.
 */
const slackConfigSchemaV1 = defineForm(
  z.object({
    signingSecret: field.ui(secret().max(256).optional(), {
      label: "Signing secret",
      description:
        "Signing secret of your Slack app. Turns on the Acknowledge button.",
      help: {
        summary: "Find it in your Slack app under Basic Information > App Credentials > Signing Secret.",
      },
      section: "app",
    }),
    botToken: field.ui(secret().max(512).optional(), {
      label: "Bot token",
      description:
        "Bot token (xoxb-...) of your Slack app with chat:write. Enables threaded incident updates for users who also set a channel ID, and (with channels:read / groups:read) lets team managers pick a team channel from a list.",
      help: {
        summary: "Find it in your Slack app under OAuth & Permissions > Bot User OAuth Token.",
      },
      placeholder: "xoxb-...",
      section: "app",
    }),
  }),
  {
    sections: [
      {
        id: "app",
        title: "Slack app",
        description:
          "Users bring their own incoming webhook, so nothing here is required. Each extra unlocks one feature.",
      },
    ],
  },
).schema;

type SlackConfig = z.infer<typeof slackConfigSchemaV1>;

/**
 * User configuration for Slack - users provide their webhook URL.
 */
const slackUserConfigSchema = defineForm(
  z.object({
    webhookUrl: field.ui(configString({}).url().max(2048), {
      label: "Webhook URL",
      description: "The address Slack gives a channel for messages from other tools. It starts with https://hooks.slack.com/.",
      help: {
        summary:
          "Create one in Slack under Apps > Incoming Webhooks > Add New Webhook to Workspace, then pick the channel.",
      },
      placeholder: "https://hooks.slack.com/services/...",
      section: "destination",
    }),
    channelId: field.ui(configString({}).max(64).optional(), {
      label: "Channel ID",
      description:
        "Channel ID (for example C0123456789) of the webhook's channel. With the bot token configured by your admin, updates of an incident are posted as replies in one thread.",
      help: {
        summary: "In Slack, open the channel details and copy the Channel ID at the bottom.",
      },
      placeholder: "C0123456789",
      section: "destination",
    }),
  }),
  {
    sections: [
      {
        id: "destination",
        title: "Where to send",
        description: "The Slack channel that receives your notifications.",
      },
    ],
  },
).schema;

type SlackUserConfig = z.infer<typeof slackUserConfigSchema>;

/**
 * A team channel's address: an incoming webhook, or (with the admin's bot
 * token) just the channel, picked from the channel list. With both, the bot
 * posts everything to the channel; the webhook is used while there is no bot
 * token.
 */
const slackTeamAddressSchema = defineForm(
  z
    .object({
      webhookUrl: field.ui(configString({}).url().max(2048).optional(), {
        label: "Webhook URL",
        description: "Slack incoming webhook URL of the team's channel. Not needed when you pick a channel.",
        placeholder: "https://hooks.slack.com/services/...",
        section: "channel",
      }),
      channelId: field.ui(configString({}).max(64).optional(), {
        label: "Channel ID",
        description:
          "Channel ID (for example C0123456789). With the admin's bot token this is enough on its own, and updates of an incident arrive as one thread.",
        placeholder: "C0123456789",
        section: "channel",
      }),
    })
    .refine((address) => address.webhookUrl !== undefined || address.channelId !== undefined, {
      message: "Enter the webhook URL or pick a channel.",
      path: ["webhookUrl"],
    }),
  {
    sections: [
      {
        id: "channel",
        title: "Team channel",
        description: "Where the team's alerts land. A webhook or a picked channel. With both, the bot posts to the channel, and the webhook is used only while no bot token is set.",
      },
    ],
  },
).schema;

type SlackTeamAddress = z.infer<typeof slackTeamAddressSchema>;

/** `contact` of a team channel addressed by channel only (bot delivery). */
export const SLACK_CHANNEL_CONTACT_PREFIX = "slack-channel:";

/** Where a send goes: a channel the bot posts to, or an incoming webhook. */
export type SlackTarget =
  | { kind: "bot"; channelId: string; token: string }
  | { kind: "webhook"; webhookUrl: string }
  | { kind: "none"; error: string };

/**
 * Where a send goes. Alerts and digests both ask here, so they always reach the
 * same channel: the bot when there is a token and a channel id (only it can
 * thread), the webhook otherwise. A team channel without a webhook arrives as
 * `contact = slack-channel:<id>`.
 */
export function slackTargetOf({
  contact,
  userConfig,
  strategyConfig,
}: {
  contact: string;
  userConfig: Partial<SlackUserConfig> | undefined;
  strategyConfig: Pick<SlackConfig, "botToken">;
}): SlackTarget {
  const channelId = userConfig?.webhookUrl
    ? userConfig.channelId
    : contact.startsWith(SLACK_CHANNEL_CONTACT_PREFIX)
      ? contact.slice(SLACK_CHANNEL_CONTACT_PREFIX.length)
      : undefined;
  if (strategyConfig.botToken && channelId) {
    return { kind: "bot", channelId, token: strategyConfig.botToken };
  }
  if (userConfig?.webhookUrl) return { kind: "webhook", webhookUrl: userConfig.webhookUrl };
  return {
    kind: "none",
    error: channelId
      ? "This Slack channel needs the bot token in the Slack settings (or a webhook URL)"
      : "User has not configured their Slack webhook URL",
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
Slack notifications are delivered via incoming webhooks that users configure individually.
Each user provides their own webhook URL in their notification settings.

No admin configuration is required to receive notifications. Two optional
settings unlock more:

- **Signing secret** (Slack app > Basic Information > Signing Secret): turns on the
  **Acknowledge** button. In the app, enable **Interactivity & Shortcuts** and set the
  Request URL to the **Acknowledge button address** shown at the end of this guide.
  The webhook must belong to this app.
- **Bot token** (OAuth & Permissions, scope \`chat:write\`, plus \`reactions:write\` to
  mark resolved threads): lets incident updates arrive as replies in one thread for
  users who also enter a channel ID. Incoming webhooks cannot thread on their own, so
  without it every update is a new message. Add \`channels:read\` (and \`groups:read\`
  for private channels) so team managers can pick a team channel from a list instead of
  pasting a webhook; the bot must be a member of the channel to post there.
`.trim();

const userInstructions = `
1. Go to [Slack API Apps](https://api.slack.com/apps) and create a new app (or select existing)
2. Under **Features**, click **Incoming Webhooks** and toggle it **On**
3. Click **Add New Webhook to Workspace**
4. Select a channel where you want to receive notifications
5. Copy the **Webhook URL** and paste it into **Webhook URL**

Optional: to get incident updates as replies in one thread, also enter the
**channel ID** of that channel (open the channel details in Slack, the ID is at the
bottom), and make sure your admin configured a bot token and the bot is a member
of the channel.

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
   * The message lives in ONE attachment so its color bar (severity) wraps the
   * Block Kit content; top-level blocks cannot be colored.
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
// hexes. Info is neutral gray (Porcelain never colors info).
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
  return markdownToSlackMrkdwn({
    markdown: escapeSlackText({ text: stripUnsafeMarkdownLinks({ markdown }) }),
  });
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
 * link button, wrapped in a severity-colored attachment, with a plain
 * fallback `text`. Untrusted text is entity-escaped so it can never ping a
 * channel or forge a link, and Slack's block limits are enforced.
 */
function buildSlackPayload({
  notification,
  now,
  interactive = true,
}: {
  notification: NotificationPayload;
  now?: Date;
  /** Render the Acknowledge button when the notification carries one. */
  interactive?: boolean;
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

  const buttons: SlackBlock[] = [];
  if (rich.link && rich.link.url.length <= SLACK_LIMITS.buttonUrl) {
    buttons.push({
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
    });
  }
  const acknowledge = interactive ? notification.interactive?.acknowledge : undefined;
  if (acknowledge) {
    buttons.push({
      type: "button",
      text: {
        type: "plain_text",
        text: truncateText({
          text: acknowledge.label ?? "Acknowledge",
          max: SLACK_LIMITS.buttonText,
        }),
        emoji: true,
      },
      action_id: SLACK_ACK_ACTION_ID,
      value: acknowledge.actionId,
      style: "primary",
    });
  }
  if (buttons.length > 0) {
    blocks.push({ type: "actions", elements: buttons });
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
  apiFetch,
}: {
  egress?: WebhookEgressOptions;
  /** Test seam for the Slack Web API (bot mode); production uses global fetch. */
  apiFetch?: typeof fetch;
} = {}): NotificationStrategy<SlackConfig, SlackUserConfig, undefined, SlackTeamAddress> {
  /** Deliver through the user's incoming webhook (SSRF guarded). */
  const sendViaWebhook = async ({
    webhookUrl,
    body,
    logger,
  }: {
    webhookUrl: string;
    body: unknown;
    logger: NotificationSendContext<SlackConfig, SlackUserConfig>["logger"];
  }): Promise<NotificationDeliveryResult> => {
    // SSRF guard: the webhook URL is user-supplied. Reject it up front if it
    // resolves to an internal/reserved address, and refuse redirects below so a
    // receiver cannot 3xx us at an internal host past this pre-flight.
    const validation = await validateWebhookUrl({
      url: webhookUrl,
      lookupFn: egress.lookupFn,
    });
    if (!validation.ok) {
      logger.warn(
        `Blocked Slack delivery to ${urlHostForLog({ url: webhookUrl })}: ${validation.error}`,
      );
      return { ok: false, failure: validation.failure, error: validation.error };
    }
    const result = await postJson({
      url: webhookUrl,
      body,
      // Pinned to the validated IP (no DNS-rebind window) and fails closed on
      // any 3xx, so a receiver cannot redirect us at an internal host.
      fetchImpl: createWebhookFetch({ logger, ...egress }),
      serviceName: "Slack",
      logger,
    });
    return result.ok
      ? { ok: true }
      : { ok: false, error: result.error, failure: result.failure, retryAfterMs: result.retryAfterMs };
  };

  /**
   * Deliver through the Web API so the message ts is known and updates can
   * reply in a thread. A vanished root (deleted message, archived channel)
   * falls back to a new message that becomes the new root.
   */
  const sendViaBot = async ({
    token,
    channel,
    payload,
    notification,
    logger,
  }: {
    token: string;
    channel: string;
    payload: SlackPayload;
    notification: NotificationPayload;
    logger: NotificationSendContext<SlackConfig, SlackUserConfig>["logger"];
  }): Promise<NotificationDeliveryResult> => {
    const thread = notification.thread;
    const root = thread?.root;
    const message = { text: payload.text, attachments: payload.attachments };

    if (thread && thread.event !== "start" && root?.meta?.channel) {
      const reply = await callSlackApi({
        method: "chat.postMessage",
        token,
        body: {
          ...message,
          channel: root.meta.channel,
          thread_ts: root.externalId,
        },
        fetchImpl: apiFetch,
        logger,
      });
      if (reply.ok) {
        if (thread.event === "resolve") {
          // Best effort: mark the thread root as resolved. Needs reactions:write.
          await callSlackApi({
            method: "reactions.add",
            token,
            body: {
              channel: root.meta.channel,
              timestamp: root.externalId,
              name: "white_check_mark",
            },
            fetchImpl: apiFetch,
            logger,
          });
        }
        return { ok: true, externalId: reply.ts };
      }
      if (!SLACK_THREAD_GONE_ERRORS.has(reply.error)) {
        return {
          ok: false,
          error: `Slack rejected the message: ${reply.error}`,
          failure: reply.failure,
          retryAfterMs: reply.retryAfterMs,
        };
      }
      logger.debug(`Slack thread root is gone (${reply.error}); starting a new thread`);
    }

    const posted = await callSlackApi({
      method: "chat.postMessage",
      token,
      body: { ...message, channel },
      fetchImpl: apiFetch,
      logger,
    });
    if (!posted.ok) {
      return {
        ok: false,
        error: `Slack rejected the message: ${posted.error}`,
        failure: posted.failure,
        retryAfterMs: posted.retryAfterMs,
      };
    }
    return {
      ok: true,
      externalId: posted.ts,
      ...(thread && posted.ts
        ? {
            threadRoot: {
              externalId: posted.ts,
              meta: { channel: posted.channel ?? channel },
            },
          }
        : {}),
    };
  };

  return {
    id: "slack",
    label: "Slack",
    description: "Get notifications in Slack",
    icon: "Hash",

    config: new Versioned({
      version: 1,
      schema: slackConfigSchemaV1,
    }),

    // Slack's own text format (mrkdwn), declared here, not named by the platform.
    messageFormat: slackMessageFormat,

    // What the channel can do: Block Kit digests, Acknowledge buttons (with
    // the signing secret), team channels, thread replies (bot mode) and an
    // inline image block. Every flag names something this strategy implements.
    capabilities: {
      digest: true,
      interactions: true,
      team: true,
      threads: true,
      images: true,
      maxBodyLength: SLACK_LIMITS.sectionText,
    },

    // User-config resolution - users enter their webhook URL
    contactResolution: { type: "user-config", field: "webhookUrl" },

    userConfig: new Versioned({
      version: 1,
      schema: slackUserConfigSchema,
    }),

    adminInstructions,
    userInstructions,

    // A team channel: an incoming webhook of the team's Slack channel and/or
    // its channel id. With the bot token the channel can be picked from the
    // list and needs no webhook (`contact` then names the channel).
    team: {
      address: new Versioned({ version: 1, schema: slackTeamAddressSchema }),
      describe: ({ address }) =>
        address.channelId ? `Slack channel ${address.channelId}` : "Slack incoming webhook",
      toRecipient: ({ address }) =>
        address.webhookUrl
          ? {
              contact: address.webhookUrl,
              userConfig: { webhookUrl: address.webhookUrl, channelId: address.channelId },
            }
          : { contact: `${SLACK_CHANNEL_CONTACT_PREFIX}${address.channelId ?? ""}`, userConfig: undefined },
      canList: ({ strategyConfig }) => Boolean(strategyConfig.botToken),
      list: async ({ strategyConfig, query }) => {
        if (!strategyConfig.botToken) return [];
        const channels = await listSlackChannels({
          token: strategyConfig.botToken,
          fetchImpl: apiFetch,
        });
        return slackChannelOptions({ channels, query });
      },
      instructions:
        "Pick the team's Slack channel from the list (when your admin configured the bot token, invite the bot to the channel first), or create an incoming webhook for it (Slack app > Incoming Webhooks > Add New Webhook) and paste its URL. A webhook plus the channel ID gets incident updates as one thread.",
    },

    interactions: slackInteractionHandler,

    async send(
      context: NotificationSendContext<SlackConfig, SlackUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { contact, userConfig, notification, logger, strategyConfig } = context;
      const target = slackTargetOf({ contact, userConfig, strategyConfig });
      if (target.kind === "none") {
        return { ok: false, failure: "permanent", error: target.error };
      }

      // Buttons only when the app's signing secret is configured, otherwise a
      // click could never be verified.
      const interactive = slackInteractionHandler.isEnabled({ strategyConfig });
      const payload = buildSlackPayload({ notification, interactive });

      // chat.postMessage returns the message ts, which is what threads need.
      return target.kind === "bot"
        ? sendViaBot({
            token: target.token,
            channel: target.channelId,
            payload,
            notification,
            logger,
          })
        : sendViaWebhook({ webhookUrl: target.webhookUrl, body: payload, logger });
    },

    async sendDigest(
      context: NotificationDigestSendContext<SlackConfig, SlackUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { contact, userConfig, digest, logger, strategyConfig } = context;
      const target = slackTargetOf({ contact, userConfig, strategyConfig });
      if (target.kind === "none") {
        return { ok: false, failure: "permanent", error: target.error };
      }
      const body = buildSlackDigestPayload({ digest });
      if (target.kind === "webhook") {
        return sendViaWebhook({ webhookUrl: target.webhookUrl, body, logger });
      }
      const posted = await callSlackApi({
        method: "chat.postMessage",
        token: target.token,
        body: { ...body, channel: target.channelId },
        fetchImpl: apiFetch,
        logger,
      });
      return posted.ok
        ? { ok: true, externalId: posted.ts }
        : {
            ok: false,
            error: `Slack rejected the message: ${posted.error}`,
            failure: posted.failure,
            retryAfterMs: posted.retryAfterMs,
          };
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
    env.registerInit({
      deps: {},
      init: async () => {
        // Get the notification strategy extension point
        const extensionPoint = env.getExtensionPoint(
          notificationStrategyExtensionPoint,
        );

        // Register the Slack strategy with our plugin metadata
        extensionPoint.register(slackStrategy);
      },
    });
  },
});

/**
 * Internal exports for the package's own unit tests. Not part of the plugin's
 * public API surface.
 * @internal
 */
export { slackInteractionHandler } from "./interactions";
export { buildSlackDigestPayload } from "./digest";
export {
  slackConfigSchemaV1,
  slackUserConfigSchema,
  buildSlackPayload,
  SLACK_LIMITS,
  slackStrategy,
  createSlackStrategy,
};
/** @internal */
export type { SlackConfig, SlackUserConfig, SlackPayload, SlackTeamAddress };
