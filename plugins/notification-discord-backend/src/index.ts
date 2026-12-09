import { z } from "zod";
import {
  createBackendPlugin,
  configString,
  Versioned,
  type NotificationStrategy,
  type NotificationSendContext,
  type NotificationDeliveryResult,
  type NotificationPayload,
} from "@checkstack/backend-api";
import {
  notificationStrategyExtensionPoint,
  postJson,
  createWebhookFetch,
  validateWebhookUrl,
  type WebhookEgressOptions,
  SUBJECT_STATUS_EMOJI,
  DISCORD_NO_MENTIONS,
  escapeDiscordText,
  omittedSubjectCount,
  toRichNotification,
  truncateText,
  type RichNotification,
} from "@checkstack/notification-backend";
import { pluginMetadata } from "./plugin-metadata";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Discord strategy.
 * Optional - no admin config required since users provide their own webhooks.
 */
const discordConfigSchemaV1 = z.object({});

type DiscordConfig = z.infer<typeof discordConfigSchemaV1>;

/**
 * User configuration for Discord - users provide their webhook URL.
 */
const discordUserConfigSchema = z.object({
  webhookUrl: configString({})
    .url()
    .max(2048)
    .describe("Discord webhook URL"),
});

type DiscordUserConfig = z.infer<typeof discordUserConfigSchema>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
## Discord Notifications

Discord notifications are delivered via webhooks that users configure individually.
Each user provides their own webhook URL in their notification settings.

No admin configuration is required for this strategy.
`.trim();

const userInstructions = `
## Create a Discord Webhook

1. Open Discord and go to the channel where you want notifications
2. Click the **gear icon** (Edit Channel) next to the channel name
3. Go to **Integrations** → **Webhooks** → **New Webhook**
4. Give your webhook a name (e.g., "Checkstack Alerts")
5. Click **Copy Webhook URL** and paste it in the field above

> **Privacy Note**: This webhook URL is private to you. Only use webhooks for channels you control.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Discord Embed Builder
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

interface DiscordEmbed {
  title: string;
  url?: string;
  description?: string;
  color: number;
  fields?: DiscordEmbedField[];
  footer?: { text: string };
  image?: { url: string };
  timestamp: string;
}

/** The JSON body POSTed to a Discord webhook. */
interface DiscordWebhookMessage {
  embeds: DiscordEmbed[];
  /** Makes every `@everyone` / `@here` / user / role mention in the embed inert. */
  allowed_mentions: { parse: string[] };
}

/** Discord's documented embed limits. */
const DISCORD_LIMITS = {
  title: 256,
  description: 4096,
  fieldName: 256,
  fieldValue: 1024,
  fields: 25,
  footer: 2048,
  /** Sum of title, description, field names/values and footer. */
  total: 6000,
} as const;

// Discord colors are decimal values
const SEVERITY_COLORS = {
  info: 0x3B_82_F6, // Blue
  warning: 0xF5_9E_0B, // Amber
  critical: 0xEF_44_44, // Red
} as const;

/** Room kept for the body when user fields have to be dropped. */
const MIN_DESCRIPTION_BUDGET = 400;

/** Break mention syntax in markdown that Discord renders as-is (the body). */
function neutralizeMentions({ text }: { text: string }): string {
  // `@everyone`, `@here`, `<@id>` and `<@&role>` all start with `@`; a
  // zero-width space after it stops Discord recognising them (the message's
  // `allowed_mentions` already suppresses pings, this keeps the text inert too).
  return text.replaceAll("@", "@\u200B");
}

function subjectLines({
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
    const name = escapeDiscordText({ text: subject.name });
    const line = subject.url
      ? `${emoji} [${name}](${subject.url})`
      : `${emoji} ${name}`;
    // +1 for the newline, and keep room for the "+N more" line.
    if (used + line.length + 1 > DISCORD_LIMITS.fieldValue - 20) break;
    lines.push(line);
    used += line.length + 1;
    shown += 1;
  }
  const hidden = subjects.length - shown + omitted;
  if (hidden > 0) lines.push(`+${hidden} more`);
  return lines.join("\n");
}

/**
 * Build the Discord embed for a notification: severity colour, a title that
 * links to the item, structured fields, an "Affected" list, a source footer and
 * the event timestamp. Every user-controlled string is escaped, and every
 * documented Discord length limit is enforced (the API rejects the whole
 * message when one is exceeded, so an over-long incident title must never be
 * able to drop a notification).
 */
function buildDiscordEmbed({
  notification,
  now,
}: {
  notification: NotificationPayload;
  now?: Date;
}): DiscordEmbed {
  const rich = toRichNotification({ notification, now });

  const embed: DiscordEmbed = {
    title: truncateText({
      text: `${rich.emoji} ${escapeDiscordText({ text: rich.title })}`,
      max: DISCORD_LIMITS.title,
    }),
    color: SEVERITY_COLORS[rich.severity],
    timestamp: rich.timestamp.toISOString(),
  };
  if (rich.link) embed.url = rich.link.url;
  if (rich.imageUrl) embed.image = { url: rich.imageUrl };

  const userFields: DiscordEmbedField[] = [];
  for (const field of rich.fields) {
    userFields.push({
      name: truncateText({
        text: escapeDiscordText({ text: field.name }),
        max: DISCORD_LIMITS.fieldName,
      }),
      value: truncateText({
        text: escapeDiscordText({ text: field.value }),
        max: DISCORD_LIMITS.fieldValue,
      }),
      inline: field.inline,
    });
  }
  const trailingFields: DiscordEmbedField[] = [];
  if (rich.subjects.length > 0) {
    trailingFields.push({
      name: "Affected",
      value: subjectLines({
        subjects: rich.subjects,
        omitted: omittedSubjectCount({ notification }),
      }),
      inline: false,
    });
  }
  if (rich.link) {
    trailingFields.push({
      name: "Link",
      value: truncateText({
        text: `[${escapeDiscordText({ text: rich.link.label })}](${rich.link.url})`,
        max: DISCORD_LIMITS.fieldValue,
      }),
      inline: false,
    });
  }
  const footerText = truncateText({
    text: rich.source ? `Checkstack · ${rich.source}` : "Checkstack",
    max: DISCORD_LIMITS.footer,
  });
  // Discord rejects the whole message above 6000 characters, so user-supplied
  // fields give way (last first) until the structure leaves room for a body.
  const fieldLength = (f: DiscordEmbedField) => f.name.length + f.value.length;
  const sumLength = (list: DiscordEmbedField[]) =>
    list.reduce((n, f) => n + fieldLength(f), 0);
  while (
    userFields.length > 0 &&
    embed.title.length +
      footerText.length +
      sumLength(userFields) +
      sumLength(trailingFields) >
      DISCORD_LIMITS.total - MIN_DESCRIPTION_BUDGET
  ) {
    userFields.pop();
  }
  const fields = [...userFields, ...trailingFields].slice(
    0,
    DISCORD_LIMITS.fields,
  );
  if (fields.length > 0) embed.fields = fields;

  embed.footer = { text: footerText };

  // The body is the only part that can eat the shared 6000-character budget,
  // so it receives whatever the rest leaves over.
  const fixedLength =
    embed.title.length +
    (embed.footer?.text.length ?? 0) +
    (embed.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0);
  const descriptionBudget = Math.min(
    DISCORD_LIMITS.description,
    DISCORD_LIMITS.total - fixedLength,
  );
  if (rich.body && descriptionBudget > 0) {
    embed.description = truncateText({
      text: neutralizeMentions({ text: rich.body }),
      max: descriptionBudget,
    });
  }

  return embed;
}

/** The full webhook body: the embed plus the mention guard. */
function buildDiscordMessage({
  notification,
  now,
}: {
  notification: NotificationPayload;
  now?: Date;
}): DiscordWebhookMessage {
  return {
    embeds: [buildDiscordEmbed({ notification, now })],
    allowed_mentions: DISCORD_NO_MENTIONS,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Discord Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Discord notification strategy using webhooks.
 *
 * `egress` is a test seam: production passes nothing (real DNS + the pinned
 * transport); tests inject a DNS / `fetch` stub so they never touch the network.
 */
function createDiscordStrategy({
  egress = {},
}: {
  egress?: WebhookEgressOptions;
} = {}): NotificationStrategy<DiscordConfig, DiscordUserConfig> {
  return {
    id: "discord",
    displayName: "Discord",
    description: "Send notifications via Discord webhooks",
    icon: "MessageCircle",

    config: new Versioned({
      version: 1,
      schema: discordConfigSchemaV1,
    }),

    // User-config resolution - users enter their webhook URL
    contactResolution: { type: "user-config", field: "webhookUrl" },

    userConfig: new Versioned({
      version: 1,
      schema: discordUserConfigSchema,
    }),

    adminInstructions,
    userInstructions,

    async send(
      context: NotificationSendContext<DiscordConfig, DiscordUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, notification, logger } = context;

      if (!userConfig?.webhookUrl) {
        return {
          success: false,
          error: "User has not configured their Discord webhook URL",
        };
      }

      // SSRF guard: the webhook URL is user-supplied. Reject it up front if it
      // resolves to an internal/reserved address, and refuse redirects below so
      // a receiver cannot 3xx us at an internal host past this pre-flight.
      const validation = await validateWebhookUrl({
        url: userConfig.webhookUrl,
        lookupFn: egress.lookupFn,
      });
      if (!validation.ok) {
        logger.warn(
          `Blocked Discord delivery to ${userConfig.webhookUrl}: ${validation.error}`,
        );
        return { success: false, error: validation.error };
      }

      const message = buildDiscordMessage({ notification });

      // Send to Discord webhook
      const result = await postJson({
        url: userConfig.webhookUrl,
        body: message,
        // Pinned to the validated IP (no DNS-rebind window) and fails closed on
        // any 3xx, so a receiver cannot redirect us at an internal host.
        fetchImpl: createWebhookFetch({ logger, ...egress }),
        serviceName: "Discord",
        logger,
      });
      return result.ok
        ? { success: true }
        : { success: false, error: result.error };
    },
  };
}

const discordStrategy = createDiscordStrategy();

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

    // Register the Discord strategy with our plugin metadata
    extensionPoint.addStrategy(discordStrategy, pluginMetadata);
  },
});

/**
 * Internal exports for the package's own unit tests. Not part of the plugin's
 * public API surface.
 * @internal
 */
export {
  discordConfigSchemaV1,
  discordUserConfigSchema,
  buildDiscordEmbed,
  buildDiscordMessage,
  DISCORD_LIMITS,
  discordStrategy,
  createDiscordStrategy,
};
/** @internal */
export type { DiscordConfig, DiscordUserConfig, DiscordEmbed, DiscordWebhookMessage };
