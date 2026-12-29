import {
  createWebhookFetch,
  notificationStrategyExtensionPoint,
  omittedSubjectCount,
  postJson,
  toRichNotification,
  truncateText,
  type NotificationDeliveryResult,
  type NotificationFailureKind,
  type NotificationDigestSendContext,
  type NotificationPayload,
  type NotificationSendContext,
  type NotificationStrategy,
  type NotificationThreadRef,
  type RichNotification,
  type WebhookEgressOptions,
  urlHostForLog,
  validateWebhookUrl,
} from "@checkstack/notification-backend-api";
import { SUBJECT_STATUS_EMOJI } from "@checkstack/notification-common";
import {
  defineForm,
  field,
  configString,
  secret,
  Versioned,
} from "@checkstack/common";
import { z } from "zod";
import { createBackendPlugin } from "@checkstack/backend-api";
import { DISCORD_NO_MENTIONS, discordMessageFormat, escapeDiscordText } from "./format";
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
const discordConfigSchemaV1 = defineForm(
  z.object({
    publicKey: field.ui(
      configString({})
        .max(64)
        .regex(/^[0-9a-fA-F]{64}$/, "Must be the 64 character hex public key")
        .optional(),
      {
        label: "Application public key",
        description:
          "Public key of your Discord application (Developer Portal > General Information). Turns on the Acknowledge button.",
        placeholder: "64 hex characters",
        section: "app",
      },
    ),
    botToken: field.ui(secret().max(256).optional(), {
      label: "Bot token",
      description:
        "Bot token of your Discord application (Developer Portal > Bot). With the server ID, team managers pick a team channel from a list instead of pasting a webhook; the bot posts there (it needs View Channel and Send Messages).",
      section: "app",
    }),
    guildId: field.ui(
      configString({})
        .max(20)
        .regex(/^\d{17,20}$/, "Must be the numeric server ID")
        .optional(),
      {
        label: "Server ID",
        description:
          "ID of your Discord server (enable Developer Mode, right-click the server > Copy Server ID). Used with the bot token for the team channel list.",
        placeholder: "123456789012345678",
        section: "app",
      },
    ),
  }),
  {
    sections: [
      {
        id: "app",
        title: "Discord application",
        description:
          "Users bring their own webhook, so nothing here is required. Each extra unlocks one feature.",
      },
    ],
  },
).schema;

type DiscordConfig = z.infer<typeof discordConfigSchemaV1>;

/**
 * User configuration for Discord - users provide their webhook URL.
 */
const discordUserConfigSchema = defineForm(
  z.object({
    webhookUrl: field.ui(configString({}).url().max(2048), {
      label: "Webhook URL",
      description: "The address Discord gives a channel for messages from other tools. It starts with https://discord.com/api/webhooks/.",
      help: {
        summary:
          "In Discord, open the server settings, choose Integrations, then Webhooks, and create a new webhook. Pick the channel and copy the webhook URL.",
      },
      placeholder: "https://discord.com/api/webhooks/...",
      section: "destination",
    }),
  }),
  {
    sections: [
      {
        id: "destination",
        title: "Where to send",
        description: "The Discord channel that receives your notifications.",
      },
    ],
  },
).schema;

type DiscordUserConfig = z.infer<typeof discordUserConfigSchema>;

/**
 * A team channel's address: a channel webhook, or (with the admin's bot token
 * and server ID) just the channel, picked from the server's channel list.
 */
const discordTeamAddressSchema = defineForm(
  z
    .object({
      webhookUrl: field.ui(configString({}).url().max(2048).optional(), {
        label: "Webhook URL",
        description: "Discord webhook URL of the team's channel. Not needed when you pick a channel.",
        placeholder: "https://discord.com/api/webhooks/...",
        section: "channel",
      }),
      channelId: field.ui(
        configString({})
          .regex(/^\d{17,20}$/, "Must be the numeric channel ID")
          .optional(),
        {
          label: "Channel ID",
          description: "Channel ID, filled in when you pick a channel (needs the admin's bot token).",
          placeholder: "123456789012345678",
          section: "channel",
        },
      ),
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
        description: "Where the team's alerts land. A webhook or a picked channel. With both, the webhook is used.",
      },
    ],
  },
).schema;

type DiscordTeamAddress = z.infer<typeof discordTeamAddressSchema>;

/** `contact` of a team channel addressed by channel only (bot delivery). */
export const DISCORD_CHANNEL_CONTACT_PREFIX = "discord-channel:";

/** Where a send goes: a webhook, or a channel the bot posts to. */
export type DiscordTarget =
  | { kind: "webhook"; webhookUrl: string }
  | { kind: "bot"; channelId: string; token: string }
  | { kind: "none"; error: string };

export function discordTargetOf({
  contact,
  userConfig,
  strategyConfig,
}: {
  contact: string;
  userConfig: Partial<DiscordUserConfig> | undefined;
  strategyConfig: DiscordConfig;
}): DiscordTarget {
  if (userConfig?.webhookUrl) return { kind: "webhook", webhookUrl: userConfig.webhookUrl };
  if (contact.startsWith(DISCORD_CHANNEL_CONTACT_PREFIX)) {
    const channelId = contact.slice(DISCORD_CHANNEL_CONTACT_PREFIX.length);
    return strategyConfig.botToken
      ? { kind: "bot", channelId, token: strategyConfig.botToken }
      : {
          kind: "none",
          error: "This Discord channel needs the bot token in the Discord settings (or a webhook URL)",
        };
  }
  return { kind: "none", error: "User has not configured their Discord webhook URL" };
}

const DISCORD_API = "https://discord.com/api/v10";

const discordChannelSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  type: z.number(),
});

/** Text (0) and announcement (5) channels: the ones a bot can post alerts in. */
const POSTABLE_CHANNEL_TYPES: ReadonlySet<number> = new Set([0, 5]);

/** Most options a destination search returns. */
export const DISCORD_CHANNEL_OPTIONS_MAX = 50;

/**
 * Picker options: the server's text and announcement channels matching the
 * query. Only the channel id is filled in, never a webhook (a credential).
 */
export function discordChannelOptions({
  channels,
  query,
}: {
  channels: Array<z.infer<typeof discordChannelSchema>>;
  query: string;
}): Array<{ address: { channelId: string }; label: string }> {
  const needle = query.trim().replace(/^#/, "").toLowerCase();
  return channels
    .filter((channel) => POSTABLE_CHANNEL_TYPES.has(channel.type) && channel.name)
    .filter((channel) => needle === "" || (channel.name ?? "").toLowerCase().includes(needle))
    .toSorted((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))
    .slice(0, DISCORD_CHANNEL_OPTIONS_MAX)
    .map((channel) => ({ address: { channelId: channel.id }, label: `#${channel.name}` }));
}

/** The server's channels (`GET /guilds/<id>/channels`). Throws on an API error. */
export async function listDiscordChannels({
  token,
  guildId,
  fetchImpl = globalThis.fetch,
}: {
  token: string;
  guildId: string;
  fetchImpl?: typeof fetch;
}): Promise<Array<z.infer<typeof discordChannelSchema>>> {
  const response = await fetchImpl(`${DISCORD_API}/guilds/${encodeURIComponent(guildId)}/channels`, {
    method: "GET",
    headers: { Authorization: `Bot ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Discord channel list failed: HTTP ${response.status}`);
  const parsed = z.array(discordChannelSchema).safeParse(await response.json());
  if (!parsed.success) throw new Error("Discord channel list returned an unexpected response");
  return parsed.data;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
Discord notifications are delivered via webhooks that users configure individually.
Each user provides their own webhook URL in their notification settings.

No admin configuration is required to receive notifications.

Optional: **Acknowledge button.** Create a Discord application, copy its
**Public Key** (General Information) into **Application public key** and set its
**Interactions Endpoint URL** to the
**Acknowledge button address** shown at the end of this guide. Buttons
only work on webhooks owned by that application (users create them through the
application's OAuth2 \`webhook.incoming\` scope); plain channel webhooks can only
show link buttons, so the Acknowledge button is not shown for them.

Optional: **team channel list.** Add the application's **Bot token** and your
**Server ID**, and invite the bot to the server. Team managers then pick a team
channel from the server's channel list instead of pasting a webhook, and the bot
posts there (it needs View Channel and Send Messages in that channel).

Updates of the same incident cannot be threaded with webhooks. Instead each update
links back to the original message, and a resolution edits the original message
and removes its button.
`.trim();

const userInstructions = `
1. Open Discord and go to the channel where you want notifications
2. Click the **gear icon** (Edit Channel) next to the channel name
3. Go to **Integrations** > **Webhooks** > **New Webhook**
4. Give your webhook a name (e.g., "Checkstack Alerts")
5. Click **Copy Webhook URL** and paste it into **Webhook URL**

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
  // zero-width space after it stops Discord recognizing them (the message's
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
 * Build the Discord embed for a notification: severity color, a title that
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
  apiFetch,
}: {
  egress?: WebhookEgressOptions;
  /** Test seam for the Discord bot API; production uses global fetch. */
  apiFetch?: typeof fetch;
} = {}): NotificationStrategy<DiscordConfig, DiscordUserConfig, undefined, DiscordTeamAddress> {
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
  }): Promise<{ error: string; failure: NotificationFailureKind } | undefined> => {
    const validation = await validateWebhookUrl({
      url: webhookUrl,
      lookupFn: egress.lookupFn,
    });
    if (validation.ok) return undefined;
    logger.warn(
      `Blocked Discord delivery to ${urlHostForLog({ url: webhookUrl })}: ${validation.error}`,
    );
    return { error: validation.error, failure: validation.failure };
  };

  type Deliverable = Exclude<DiscordTarget, { kind: "none" }>;

  /** POST a message; returns the created message when known. */
  const post = async ({
    target,
    message,
    logger,
  }: {
    target: Deliverable;
    message: unknown;
    logger: Logger;
  }): Promise<
    | { ok: true; created: z.infer<typeof discordMessageSchema> | undefined }
    | { ok: false; error: string; failure?: NotificationFailureKind; retryAfterMs?: number }
  > => {
    const result =
      target.kind === "webhook"
        ? await postJson({
            url: withWait({ url: target.webhookUrl }),
            body: message,
            // Pinned to the validated IP (no DNS-rebind window) and fails closed on
            // any 3xx, so a receiver cannot redirect us at an internal host.
            fetchImpl: createWebhookFetch({ logger, ...egress }),
            serviceName: "Discord",
            logger,
          })
        : await postJson({
            // The bot API is a fixed host: no user-supplied URL to guard.
            url: `${DISCORD_API}/channels/${encodeURIComponent(target.channelId)}/messages`,
            body: message,
            headers: { Authorization: `Bot ${target.token}` },
            redirect: "error",
            ...(apiFetch ? { fetchImpl: apiFetch } : {}),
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
    target,
    root,
    logger,
  }: {
    target: Deliverable;
    root: NotificationThreadRef;
    logger: Logger;
  }): Promise<"edited" | "gone" | "failed"> => {
    const url =
      target.kind === "webhook"
        ? webhookMessageUrl({ webhookUrl: target.webhookUrl, messageId: root.externalId })
        : /^\d+$/.test(root.externalId)
          ? `${DISCORD_API}/channels/${encodeURIComponent(target.channelId)}/messages/${root.externalId}`
          : undefined;
    if (!url) return "failed";
    try {
      const doFetch =
        target.kind === "webhook"
          ? createWebhookFetch({ logger, ...egress })
          : (apiFetch ?? globalThis.fetch);
      const response = await doFetch(url, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(target.kind === "bot" ? { Authorization: `Bot ${target.token}` } : {}),
        },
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

  /** Resolve and guard where a send goes; an error string when it cannot. */
  const resolveTarget = async ({
    contact,
    userConfig,
    strategyConfig,
    logger,
  }: {
    contact: string;
    userConfig: Partial<DiscordUserConfig> | undefined;
    strategyConfig: DiscordConfig;
    logger: Logger;
  }): Promise<Deliverable | { error: string; failure: NotificationFailureKind }> => {
    const target = discordTargetOf({ contact, userConfig, strategyConfig });
    if (target.kind === "none") return { error: target.error, failure: "permanent" };
    if (target.kind === "webhook") {
      const blocked = await guard({ webhookUrl: target.webhookUrl, logger });
      if (blocked) return blocked;
    }
    return target;
  };

  return {
    id: "discord",
    label: "Discord",
    description: "Get notifications in Discord",
    icon: "MessageCircle",

    config: new Versioned({
      version: 1,
      schema: discordConfigSchemaV1,
    }),

    // Discord renders markdown natively; escaping is the channel's own.
    messageFormat: discordMessageFormat,

    // Embed digests, the Acknowledge button (with the public key), team
    // channels, editing the thread root on resolve, and an embed image.
    capabilities: {
      digest: true,
      interactions: true,
      team: true,
      threads: true,
      images: true,
      maxBodyLength: DISCORD_LIMITS.description,
    },

    // User-config resolution - users enter their webhook URL
    contactResolution: { type: "user-config", field: "webhookUrl" },

    userConfig: new Versioned({
      version: 1,
      schema: discordUserConfigSchema,
    }),

    adminInstructions,
    userInstructions,

    // A team channel: a webhook of the team's Discord channel, or (with the
    // bot token and server ID) a channel picked from the server's list.
    team: {
      address: new Versioned({ version: 1, schema: discordTeamAddressSchema }),
      describe: ({ address }) =>
        address.webhookUrl ? "Discord channel webhook" : `Discord channel ${address.channelId ?? ""}`,
      toRecipient: ({ address }) =>
        address.webhookUrl
          ? { contact: address.webhookUrl, userConfig: { webhookUrl: address.webhookUrl } }
          : {
              contact: `${DISCORD_CHANNEL_CONTACT_PREFIX}${address.channelId ?? ""}`,
              userConfig: undefined,
            },
      canList: ({ strategyConfig }) => Boolean(strategyConfig.botToken && strategyConfig.guildId),
      list: async ({ strategyConfig, query }) => {
        if (!strategyConfig.botToken || !strategyConfig.guildId) return [];
        const channels = await listDiscordChannels({
          token: strategyConfig.botToken,
          guildId: strategyConfig.guildId,
          fetchImpl: apiFetch,
        });
        return discordChannelOptions({ channels, query });
      },
      instructions:
        "Pick the team's Discord channel from the list (when your admin configured the bot), or in the channel open Edit Channel > Integrations > Webhooks, create a webhook and paste its URL.",
    },

    interactions: discordInteractionHandler,

    async send(
      context: NotificationSendContext<DiscordConfig, DiscordUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { contact, userConfig, notification, logger, strategyConfig } = context;

      const target = await resolveTarget({ contact, userConfig, strategyConfig, logger });
      if ("error" in target) return { ok: false, failure: target.failure, error: target.error };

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
          target,
          message: buildDiscordMessage({
            notification,
            interactive: interactive && withButton,
            reference,
          }),
          logger,
        });
        if (!result.ok) {
          return { ok: false, error: result.error, failure: result.failure, retryAfterMs: result.retryAfterMs };
        }
        const created = result.created;
        return {
          ok: true,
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
        const edited = await editRoot({ target, root, logger });
        // The original message was deleted: the resolution starts a new thread.
        if (edited === "gone") return postNew({ withButton: false });
      }

      // Webhooks cannot reply natively: the follow-up points back to the root.
      const followUp = await post({
        target,
        message: buildDiscordMessage({
          notification,
          interactive: interactive && thread.event === "update",
          reference: updateReference({ root }),
        }),
        logger,
      });
      return followUp.ok
        ? { ok: true, externalId: followUp.created?.id }
        : { ok: false, error: followUp.error, failure: followUp.failure, retryAfterMs: followUp.retryAfterMs };
    },

    async sendDigest(
      context: NotificationDigestSendContext<DiscordConfig, DiscordUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { contact, userConfig, digest, logger, strategyConfig } = context;
      const target = await resolveTarget({ contact, userConfig, strategyConfig, logger });
      if ("error" in target) return { ok: false, failure: target.failure, error: target.error };
      const result = await post({
        target,
        message: buildDiscordDigestMessage({ digest }),
        logger,
      });
      return result.ok
        ? { ok: true, externalId: result.created?.id }
        : { ok: false, error: result.error, failure: result.failure, retryAfterMs: result.retryAfterMs };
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
export type {
  DiscordConfig,
  DiscordUserConfig,
  DiscordTeamAddress,
  DiscordEmbed,
  DiscordWebhookMessage,
};
