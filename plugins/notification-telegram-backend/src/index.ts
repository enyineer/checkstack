import { failureOfStatus, type NotificationFailureKind, notificationStrategyExtensionPoint, type NotificationDeliveryResult, type NotificationDigestSendContext, type NotificationPayload, type NotificationSendContext, type NotificationStrategy } from "@checkstack/notification-backend-api";
import { z } from "zod";
import { Bot } from "grammy";
import { createBackendPlugin, parseRetryAfter } from "@checkstack/backend-api";
import {
  buildTelegramMessage,
  TELEGRAM_MAX_MESSAGE_LENGTH,
  telegramPlainText,
  telegramMessageFormat,
  type TelegramMessage,
} from "./message";
import { buildTelegramDigest } from "./digest";
import {
  telegramInteractions,
  TELEGRAM_WEBHOOK_SECRET_PATTERN,
} from "./interactions";
import { pluginMetadata } from "./plugin-metadata";
import {
  egressErrorText,
  extractErrorMessage,
  defineForm,
  field,
  Versioned,
  secret,
} from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schema
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Telegram strategy.
 */
const telegramConfigSchemaV1 = defineForm(
  z.object({
    botToken: field.ui(secret().max(512), {
      label: "Bot token",
      description: "The token @BotFather gives you when you create the bot.",
      help: {
        summary: "Send /newbot to @BotFather in Telegram. It replies with the token.",
      },
      placeholder: "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11",
      section: "bot",
    }),
    webhookSecret: field.ui(
      secret()
        .max(256)
        .regex(
          TELEGRAM_WEBHOOK_SECRET_PATTERN,
          "1-256 characters: letters, digits, underscore or hyphen",
        )
        .optional(),
      {
        label: "Webhook secret",
        description:
          "Secret token of the Acknowledge button webhook. Set it to show the button.",
        help: {
          summary:
            "Any string of letters, digits, underscore or hyphen that you choose. Telegram sends it back with every button press so Checkstack can verify the call.",
        },
        section: "bot",
      },
    ),
  }),
  {
    sections: [
      {
        id: "bot",
        title: "Telegram bot",
        description: "The bot that sends messages to your users.",
      },
    ],
  },
).schema;

type TelegramConfig = z.infer<typeof telegramConfigSchemaV1>;

/**
 * User configuration for Telegram - users provide their own chat ID.
 */
const telegramUserConfigSchema = defineForm(
  z.object({
    chatId: field.ui(z.string().min(1).max(128), {
      label: "Chat ID",
      description: "The number of your own chat, for example 123456789. The bot sends your notifications there.",
      help: {
        summary: "Start a chat with the Checkstack bot, then message @userinfobot to see your numeric ID.",
      },
      placeholder: "123456789",
      section: "chat",
    }),
  }),
  {
    sections: [
      {
        id: "chat",
        title: "Your Telegram chat",
        description: "The chat that receives your notifications.",
      },
    ],
  },
).schema;

type TelegramUserConfig = z.infer<typeof telegramUserConfigSchema>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = ({
  publicBaseUrl,
}: {
  publicBaseUrl: string | undefined;
}): string =>
  `
1. Open [@BotFather](https://t.me/BotFather) in Telegram
2. Send \`/newbot\` and follow the prompts to create your bot
3. Copy the **Bot Token** (format: \`123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11\`)
4. Send \`/setdomain\` to BotFather and set your domain (e.g., \`yourdomain.com\`)

> **Note**: The domain must match where Checkstack is hosted for the Login Widget to work.

## Optional: Acknowledge button

Incident notifications can carry an **Acknowledge** button. Telegram sends the click to a webhook, so register it once:

1. Choose a random **Webhook secret** (1-256 characters: letters, digits, \`_\` or \`-\`) and enter it in **Webhook secret**
2. Run this once, replacing the placeholders:

\`\`\`bash
curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \\
  -d url=${publicBaseUrl ?? "https://your-checkstack-address"}/api/notification/interactions/notification-telegram.telegram \\
  -d secret_token=<SECRET> \\
  -d allowed_updates='["callback_query"]'
\`\`\`

Checkstack must be reachable from the internet over HTTPS. Without a webhook secret no button is shown. People who click are asked to link their Telegram account to Checkstack the first time.

> **Note**: A bot can have only one webhook. If the bot already uses one, do not enable this.
`.trim();

const userInstructions = `
1. Start a chat with your organization's notification bot
2. Send any message to the bot
3. Open [@userinfobot](https://t.me/userinfobot) and send \`/start\` to get your Chat ID
4. Enter it in **Chat ID** and save

> **Note**: Make sure you've messaged the notification bot before sending a notification, or the bot won't be able to reach you.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Telegram Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

type TelegramSendOptions = {
  /** Left out for a message sent as plain text. */
  parse_mode?: "HTML";
  reply_markup?: TelegramMessage["replyMarkup"];
  link_preview_options: TelegramMessage["linkPreviewOptions"];
  disable_notification: boolean;
  reply_parameters?: {
    message_id: number;
    allow_sending_without_reply: boolean;
  };
};

/** The slice of grammY's `Bot` the strategy uses (a test seam). */
export interface TelegramBotLike {
  api: {
    sendMessage: (
      chatId: string,
      text: string,
      options: TelegramSendOptions,
    ) => Promise<{ message_id: number }>;
    editMessageReplyMarkup?: (
      chatId: string,
      messageId: number,
      options: { reply_markup: { inline_keyboard: never[] } },
    ) => Promise<unknown>;
  };
}

/** grammY's `GrammyError` payload for a flood-control rejection. */
const floodControlErrorSchema = z.object({
  error_code: z.literal(429),
  parameters: z.object({ retry_after: z.number().optional() }).optional(),
});

/**
 * The wait Telegram asked for (`parameters.retry_after`, seconds) when `error`
 * is an HTTP 429 flood-control rejection; undefined for any other error.
 */
export function telegramRetryAfterMs({ error }: { error: unknown }): number | undefined {
  const parsed = floodControlErrorSchema.safeParse(error);
  if (!parsed.success) return undefined;
  return parseRetryAfter({ body: { parameters: parsed.data.parameters }, nowMs: Date.now() });
}

const telegramErrorSchema = z.object({ error_code: z.number() });

/**
 * What a failed call means: 403 is a person who blocked the bot (or a group it
 * was removed from), other refusals repeat; anything else may pass later.
 */
export function telegramFailure({ error }: { error: unknown }): NotificationFailureKind {
  const parsed = telegramErrorSchema.safeParse(error);
  if (!parsed.success) return "retryable";
  return parsed.data.error_code === 403
    ? "recipient-gone"
    : failureOfStatus({ status: parsed.data.error_code });
}

/** Telegram's wording when it cannot read a message's formatting. */
const UNREADABLE_FORMATTING = /can't parse entities/i;

/** Longest one Bot API call may take; grammY waits 500 seconds on its own. */
const TELEGRAM_TIMEOUT_SECONDS = 15;

/** Telegram's wording when the message to reply to was deleted. */
const REPLY_NOT_FOUND = /repl(?:y|ied)[\w\s]*not found|message to reply not found/i;

async function deliver({
  bot,
  chatId,
  message,
  thread,
}: {
  bot: TelegramBotLike;
  chatId: string;
  message: TelegramMessage;
  thread: NotificationPayload["thread"];
}): Promise<NotificationDeliveryResult> {
  const base = {
    reply_markup: message.replyMarkup,
    link_preview_options: message.linkPreviewOptions,
    disable_notification: message.disableNotification,
  };
  // A message Telegram refuses for its formatting is sent again without any:
  // plain words beat a lost alert.
  const post = async (
    options: Omit<TelegramSendOptions, "parse_mode">,
  ): Promise<{ message_id: number }> => {
    try {
      return await bot.api.sendMessage(chatId, message.text, {
        ...options,
        parse_mode: "HTML",
      });
    } catch (error) {
      if (!UNREADABLE_FORMATTING.test(extractErrorMessage(error, ""))) throw error;
      return bot.api.sendMessage(chatId, telegramPlainText({ html: message.text }), options);
    }
  };
  const rootId = thread?.root ? Number(thread.root.externalId) : Number.NaN;
  const canReply =
    thread !== undefined && thread.event !== "start" && Number.isInteger(rootId);

  let sent: { message_id: number };
  let rootReplaced = false;
  if (canReply) {
    try {
      sent = await post({
        ...base,
        reply_parameters: {
          message_id: rootId,
          allow_sending_without_reply: true,
        },
      });
    } catch (error) {
      if (!REPLY_NOT_FOUND.test(extractErrorMessage(error, ""))) throw error;
      // The original is gone: fall back to a fresh message that becomes the root.
      sent = await post(base);
      rootReplaced = true;
    }
  } else {
    sent = await post(base);
  }

  if (canReply && !rootReplaced && thread?.event === "resolve") {
    // Best effort: the resolved thread no longer needs its Acknowledge button.
    try {
      await bot.api.editMessageReplyMarkup?.(chatId, rootId, {
        reply_markup: { inline_keyboard: [] },
      });
    } catch {
      // The root may be gone or already without buttons.
    }
  }

  const establishesRoot =
    thread !== undefined && (!canReply || rootReplaced);
  return {
    ok: true,
    externalId: String(sent.message_id),
    ...(establishesRoot
      ? { threadRoot: { externalId: String(sent.message_id) } }
      : {}),
  };
}

/**
 * Telegram notification strategy using grammY. `createBot` is a test seam:
 * production builds a real `Bot`; tests inject a stub so nothing hits the
 * network.
 */
function createTelegramStrategy({
  createBot = (token: string) => new Bot(token, {
      client: { timeoutSeconds: TELEGRAM_TIMEOUT_SECONDS },
    }) as unknown as TelegramBotLike,
}: {
  createBot?: (token: string) => TelegramBotLike;
} = {}): NotificationStrategy<TelegramConfig, TelegramUserConfig, undefined, TelegramUserConfig> {
  return {
    id: "telegram",
    label: "Telegram",
    description: "Get notifications in Telegram",
    icon: "Send",

    config: new Versioned({
      version: 1,
      schema: telegramConfigSchemaV1,
    }),

    // Telegram's HTML parse mode.
    messageFormat: telegramMessageFormat,

    // HTML digests, the Acknowledge button, team groups, replies to the
    // thread root, and a link preview that shows the image.
    capabilities: {
      digest: true,
      interactions: true,
      team: true,
      threads: true,
      images: true,
      maxBodyLength: TELEGRAM_MAX_MESSAGE_LENGTH,
    },

    // User-config resolution - users enter their chat ID manually
    contactResolution: { type: "user-config", field: "chatId" },

    userConfig: new Versioned({
      version: 1,
      schema: telegramUserConfigSchema,
    }),

    adminInstructions,
    userInstructions,

    // A team channel: a Telegram group the bot was added to.
    team: {
      address: new Versioned({
        version: 1,
        schema: defineForm(
          z.object({
            chatId: field.ui(z.string().min(1).max(128), {
              label: "Chat ID",
              description: "The number of the team's group. It starts with -100.",
              placeholder: "-1001234567890",
              section: "chat",
            }),
          }),
          {
            sections: [
              {
                id: "chat",
                title: "Team Telegram group",
                description: "The group the bot posts the team's alerts to.",
              },
            ],
          },
        ).schema,
      }),
      describe: ({ address }) => `Telegram chat ${address.chatId}`,
      toRecipient: ({ address }) => ({ contact: address.chatId, userConfig: address }),
      instructions:
        "Add the Checkstack bot to the team's Telegram group and enter the group's chat ID.",
    },

    async send(
      context: NotificationSendContext<TelegramConfig, TelegramUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, notification, strategyConfig } = context;

      if (!strategyConfig.botToken) {
        return {
          ok: false,
          failure: "permanent",
          error: "Telegram bot token not configured",
        };
      }

      if (!userConfig?.chatId) {
        return {
          ok: false,
          failure: "permanent",
          error: "User has not configured their Telegram chat ID",
        };
      }

      try {
        const bot = createBot(strategyConfig.botToken);
        const message = buildTelegramMessage({ notification });
        return await deliver({
          bot,
          chatId: userConfig.chatId,
          message,
          thread: notification.thread,
        });
      } catch (error) {
        const message = egressErrorText({ error });
        return {
          ok: false,
          error: `Failed to send Telegram message: ${message}`,
          failure: telegramFailure({ error }),
          retryAfterMs: telegramRetryAfterMs({ error }),
        };
      }
    },

    async sendDigest(
      context: NotificationDigestSendContext<TelegramConfig, TelegramUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, digest, strategyConfig } = context;
      if (!strategyConfig.botToken) {
        return { ok: false, failure: "permanent", error: "Telegram bot token not configured" };
      }
      if (!userConfig?.chatId) {
        return {
          ok: false,
          failure: "permanent",
          error: "User has not configured their Telegram chat ID",
        };
      }
      try {
        const bot = createBot(strategyConfig.botToken);
        return await deliver({
          bot,
          chatId: userConfig.chatId,
          message: buildTelegramDigest({ digest }),
          thread: undefined,
        });
      } catch (error) {
        const message = egressErrorText({ error });
        return {
          ok: false,
          error: `Failed to send Telegram digest: ${message}`,
          failure: telegramFailure({ error }),
          retryAfterMs: telegramRetryAfterMs({ error }),
        };
      }
    },

    interactions: telegramInteractions,
  };
}

const telegramStrategy = createTelegramStrategy();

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

        // Register the Telegram strategy with our plugin metadata
        extensionPoint.register(telegramStrategy);
      },
    });
  },
});

export {
  telegramConfigSchemaV1,
  telegramUserConfigSchema,
  telegramStrategy,
  createTelegramStrategy,
};
