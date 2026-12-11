import { z } from "zod";
import {
  createBackendPlugin,
  configString,
  Versioned,
  type NotificationStrategy,
  type NotificationSendContext,
  type NotificationDeliveryResult,
  type NotificationPayload,
  type NotificationDigestSendContext,
  type NotificationThreadRef,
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
import {
  discordInteractionHandler,
  DISCORD_ACK_PREFIX,
} from "./interactions";
import { buildDiscordDigestMessage } from "./digest";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Discord strategy. Optional: users provide their own
 * webhooks. The public key only unlocks the interactive Acknowledge button.
 */
const discordConfigSchemaV1 = z.object({
  publicKey: configString({})
    .max(64)
    .regex(/^[0-9a-fA-F]{64}$/, "Must be the 64 character hex public key")
    .optional()
    .describe(
      "Public key of your Discord application (Developer Portal > General Information). Enables the Acknowledge button; set the application's Interactions Endpoint URL to <BASE_URL>/api/notification/interactions/notification-discord.discord.",
    ),
});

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

No admin configuration is required to receive notifications.

Optional: **Acknowledge button.** Create a Discord application, copy its
**Public Key** (General Information) into the field above and set its
**Interactions Endpoint URL** to
\`<BASE_URL>/api/notification/interactions/notification-discord.discord\`. Buttons
only work on webhooks owned by that application (users create them through the
application's OAuth2 \`webhook.incoming\` scope); plain channel webhooks can only
show link buttons, so the Acknowledge button is not shown for them.

Updates of the same incident cannot be threaded with webhooks. Instead each update
links back to the original message, and a resolution edits the original message
and removes its button.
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
  /** Action row with the Acknowledge button (application-owned webhooks only). */
  components?: DiscordActionRow[];
}

interface DiscordActionRow {
  type: 1;
  components: Array<{
    type: 2;
    style: 1;
    label: string;
    custom_id: string;
  }>;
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
  reference,
}: {
  notification: NotificationPayload;
  now?: Date;
  /** Already-escaped line placed before the body (e.g. "Update to ..."). */
  reference?: string;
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
  if ((rich.body || reference) && descriptionBudget > 0) {
    const text = [reference, rich.body ? neutralizeMentions({ text: rich.body }) : ""]
      .filter(Boolean)
      .join("\n\n");
    embed.description = truncateText({ text, max: descriptionBudget });
  }

  return embed;
}

/** The full webhook body: the embed plus the mention guard. */
function buildDiscordMessage({
  notification,
  now,
  interactive = true,
  reference,
}: {
  notification: NotificationPayload;
  now?: Date;
  /** Render the Acknowledge button when the notification carries one. */
  interactive?: boolean;
  reference?: string;
}): DiscordWebhookMessage {
  const acknowledge = interactive
    ? notification.interactive?.acknowledge
    : undefined;
  return {
    embeds: [buildDiscordEmbed({ notification, now, reference })],
    allowed_mentions: DISCORD_NO_MENTIONS,
    ...(acknowledge
      ? {
          components: [
            {
              type: 1 as const,
              components: [
                {
                  type: 2 as const,
                  style: 1 as const,
                  label: truncateText({
                    text: acknowledge.label ?? "Acknowledge",
                    max: 80,
                  }),
                  custom_id: `${DISCORD_ACK_PREFIX}${acknowledge.actionId}`,
                },
              ],
            },
          ],
        }
      : {}),
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Webhook helpers (message ids, threading)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const discordMessageSchema = z.object({
  id: z.string().min(1),
  channel_id: z.string().optional(),
  guild_id: z.string().optional(),
});

/** Add `wait=true` so Discord answers with the created message (its id). */
function withWait({ url }: { url: string }): string {
  const parsed = new URL(url);
  parsed.searchParams.set("wait", "true");
  return parsed.toString();
}

/**
 * URL of a message created through this webhook, for editing. Null when the
 * webhook URL is not the standard `/webhooks/<id>/<token>` shape.
 */
function webhookMessageUrl({
  webhookUrl,
  messageId,
}: {
  webhookUrl: string;
  messageId: string;
}): string | undefined {
  const parsed = new URL(webhookUrl);
  const match = /^(.*\/webhooks\/\d+\/[^/]+)\/?$/.exec(parsed.pathname);
  if (!match || !/^\d+$/.test(messageId)) return undefined;
  return `${parsed.origin}${match[1]}/messages/${messageId}`;
}

/** Reference line ("Update to <jump link or title>") for a follow-up message. */
function updateReference({ root }: { root: NotificationThreadRef }): string {
  const title = escapeDiscordText({ text: root.meta?.title ?? "the original message" });
  const { guildId, channelId } = root.meta ?? {};
  return guildId && channelId
    ? `↩ Update to [${title}](https://discord.com/channels/${guildId}/${channelId}/${root.externalId})`
    : `↩ Update to **${title}**`;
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
} = {}): NotificationStrategy<DiscordConfig, DiscordUserConfig, undefined, DiscordUserConfig> {
  type Logger = NotificationSendContext<DiscordConfig, DiscordUserConfig>["logger"];

  /**
   * SSRF pre-flight for the user-supplied webhook URL (the delivery itself goes
   * through the pinned `createWebhookFetch`, which also refuses redirects).
   */
  const guard = async ({
    webhookUrl,
    logger,
  }: {
    webhookUrl: string;
    logger: Logger;
  }): Promise<string | undefined> => {
    const validation = await validateWebhookUrl({
      url: webhookUrl,
      lookupFn: egress.lookupFn,
    });
    if (validation.ok) return undefined;
    logger.warn(`Blocked Discord delivery to ${webhookUrl}: ${validation.error}`);
    return validation.error;
  };

  /** POST a message with `wait=true`; returns the created message when known. */
  const post = async ({
    webhookUrl,
    message,
    logger,
  }: {
    webhookUrl: string;
    message: unknown;
    logger: Logger;
  }): Promise<
    | { ok: true; created: z.infer<typeof discordMessageSchema> | undefined }
    | { ok: false; error: string }
  > => {
    const result = await postJson({
      url: withWait({ url: webhookUrl }),
      body: message,
      // Pinned to the validated IP (no DNS-rebind window) and fails closed on
      // any 3xx, so a receiver cannot redirect us at an internal host.
      fetchImpl: createWebhookFetch({ logger, ...egress }),
      serviceName: "Discord",
      logger,
    });
    if (!result.ok) return result;
    // 204 / an unreadable body just means the id is unknown (no threading).
    const created = discordMessageSchema.safeParse(
      await result.response.json().catch(() => {}),
    );
    return { ok: true, created: created.success ? created.data : undefined };
  };

  /** PATCH the root message. Reports `gone` when Discord answers 404. */
  const editRoot = async ({
    webhookUrl,
    root,
    logger,
  }: {
    webhookUrl: string;
    root: NotificationThreadRef;
    logger: Logger;
  }): Promise<"edited" | "gone" | "failed"> => {
    const url = webhookMessageUrl({ webhookUrl, messageId: root.externalId });
    if (!url) return "failed";
    try {
      const webhookFetch = createWebhookFetch({ logger, ...egress });
      const response = await webhookFetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // Embeds are left as sent; the marker sits above them and the
          // Acknowledge button goes away.
          content: `✅ **Resolved** <t:${Math.floor(Date.now() / 1000)}:R>`,
          components: [],
          allowed_mentions: DISCORD_NO_MENTIONS,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 404) return "gone";
      return response.ok ? "edited" : "failed";
    } catch (error) {
      logger.warn("Could not edit the Discord thread root", { error });
      return "failed";
    }
  };

  return {
    id: "discord",
    label: "Discord",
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

    // A team channel: a webhook of the team's Discord channel.
    team: {
      address: new Versioned({ version: 1, schema: discordUserConfigSchema }),
      describe: () => "Discord channel webhook",
      toRecipient: ({ address }) => ({ contact: address.webhookUrl, userConfig: address }),
      instructions:
        "In the team's Discord channel open Edit Channel > Integrations > Webhooks, create a webhook and paste its URL. The verification code is posted to the channel.",
    },

    interactions: discordInteractionHandler,

    async send(
      context: NotificationSendContext<DiscordConfig, DiscordUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, notification, logger, strategyConfig } = context;

      if (!userConfig?.webhookUrl) {
        return {
          success: false,
          error: "User has not configured their Discord webhook URL",
        };
      }
      const webhookUrl = userConfig.webhookUrl;
      const blocked = await guard({ webhookUrl, logger });
      if (blocked) return { success: false, error: blocked };

      // The button only works when the application can verify the click.
      const interactive = discordInteractionHandler.isEnabled({ strategyConfig });
      const thread = notification.thread;
      const root = thread && thread.event !== "start" ? thread.root : undefined;

      /** Post as a (new) message; it becomes the thread root when threaded. */
      const postNew = async ({
        reference,
        withButton,
      }: {
        reference?: string;
        withButton: boolean;
      }): Promise<NotificationDeliveryResult> => {
        const result = await post({
          webhookUrl,
          message: buildDiscordMessage({
            notification,
            interactive: interactive && withButton,
            reference,
          }),
          logger,
        });
        if (!result.ok) return { success: false, error: result.error };
        const created = result.created;
        return {
          success: true,
          externalId: created?.id,
          ...(thread && created
            ? {
                threadRoot: {
                  externalId: created.id,
                  meta: {
                    ...(created.channel_id ? { channelId: created.channel_id } : {}),
                    ...(created.guild_id ? { guildId: created.guild_id } : {}),
                    title: truncateText({ text: notification.title, max: 200 }),
                  },
                },
              }
            : {}),
        };
      };

      if (!thread || !root) return postNew({ withButton: true });

      if (thread.event === "resolve") {
        const edited = await editRoot({ webhookUrl, root, logger });
        // The original message was deleted: the resolution starts a new thread.
        if (edited === "gone") return postNew({ withButton: false });
      }

      // Webhooks cannot reply natively: the follow-up points back to the root.
      const followUp = await post({
        webhookUrl,
        message: buildDiscordMessage({
          notification,
          interactive: interactive && thread.event === "update",
          reference: updateReference({ root }),
        }),
        logger,
      });
      return followUp.ok
        ? { success: true, externalId: followUp.created?.id }
        : { success: false, error: followUp.error };
    },

    async sendDigest(
      context: NotificationDigestSendContext<DiscordConfig, DiscordUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, digest, logger } = context;
      if (!userConfig?.webhookUrl) {
        return {
          success: false,
          error: "User has not configured their Discord webhook URL",
        };
      }
      const blocked = await guard({ webhookUrl: userConfig.webhookUrl, logger });
      if (blocked) return { success: false, error: blocked };
      const result = await post({
        webhookUrl: userConfig.webhookUrl,
        message: buildDiscordDigestMessage({ digest }),
        logger,
      });
      return result.ok
        ? { success: true, externalId: result.created?.id }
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
    env.registerInit({
      deps: {},
      init: async () => {
        // Get the notification strategy extension point
        const extensionPoint = env.getExtensionPoint(
          notificationStrategyExtensionPoint,
        );

        // Register the Discord strategy with our plugin metadata
        extensionPoint.register(discordStrategy);
      },
    });
  },
});

/**
 * Internal exports for the package's own unit tests. Not part of the plugin's
 * public API surface.
 * @internal
 */
export { discordInteractionHandler } from "./interactions";
export { buildDiscordDigestMessage } from "./digest";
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
