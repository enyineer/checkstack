import { z } from "zod";
import { Bot } from "grammy";
import {
  createBackendPlugin,
  configString,
  Versioned,
  type NotificationStrategy,
  type NotificationSendContext,
  type NotificationDeliveryResult,
} from "@checkstack/backend-api";
import { notificationStrategyExtensionPoint } from "@checkstack/notification-backend";
import { buildTelegramMessage, type TelegramMessage } from "./message";
import { pluginMetadata } from "./plugin-metadata";
import { extractErrorMessage } from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schema
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Telegram strategy.
 */
const telegramConfigSchemaV1 = z.object({
  botToken: configString({ "x-secret": true })
    .max(512)
    .describe("Telegram bot API token from @BotFather"),
});

type TelegramConfig = z.infer<typeof telegramConfigSchemaV1>;

/**
 * User configuration for Telegram - users provide their own chat ID.
 */
const telegramUserConfigSchema = z.object({
  chatId: z.string().min(1).max(128).describe("Your Telegram chat ID"),
});

type TelegramUserConfig = z.infer<typeof telegramUserConfigSchema>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
## Setup a Telegram Bot

1. Open [@BotFather](https://t.me/BotFather) in Telegram
2. Send \`/newbot\` and follow the prompts to create your bot
3. Copy the **Bot Token** (format: \`123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11\`)
4. Send \`/setdomain\` to BotFather and set your domain (e.g., \`yourdomain.com\`)

> **Note**: The domain must match where Checkstack is hosted for the Login Widget to work.
`.trim();

const userInstructions = `
## Get Your Telegram Chat ID

1. Start a chat with your organization's notification bot
2. Send any message to the bot
3. Open [@userinfobot](https://t.me/userinfobot) and send \`/start\` to get your Chat ID
4. Enter your Chat ID in the field above and save

> **Note**: Make sure you've messaged the notification bot before sending a notification, or the bot won't be able to reach you.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Telegram Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** The slice of grammY's `Bot` the strategy uses (a test seam). */
export interface TelegramBotLike {
  api: {
    sendMessage: (
      chatId: string,
      text: string,
      options: {
        parse_mode: "HTML";
        reply_markup?: TelegramMessage["replyMarkup"];
        link_preview_options: TelegramMessage["linkPreviewOptions"];
        disable_notification: boolean;
      },
    ) => Promise<{ message_id: number }>;
  };
}

/**
 * Telegram notification strategy using grammY. `createBot` is a test seam:
 * production builds a real `Bot`; tests inject a stub so nothing hits the
 * network.
 */
function createTelegramStrategy({
  createBot = (token: string) => new Bot(token) as unknown as TelegramBotLike,
}: {
  createBot?: (token: string) => TelegramBotLike;
} = {}): NotificationStrategy<TelegramConfig, TelegramUserConfig> {
  return {
    id: "telegram",
    displayName: "Telegram",
    description: "Send notifications via Telegram bot messages",
    icon: "Send",

    config: new Versioned({
      version: 1,
      schema: telegramConfigSchemaV1,
    }),

    // User-config resolution - users enter their chat ID manually
    contactResolution: { type: "user-config", field: "chatId" },

    userConfig: new Versioned({
      version: 1,
      schema: telegramUserConfigSchema,
    }),

    adminInstructions,
    userInstructions,

    async send(
      context: NotificationSendContext<TelegramConfig, TelegramUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, notification, strategyConfig } = context;

      if (!strategyConfig.botToken) {
        return {
          success: false,
          error: "Telegram bot token not configured",
        };
      }

      if (!userConfig?.chatId) {
        return {
          success: false,
          error: "User has not configured their Telegram chat ID",
        };
      }

      try {
        const bot = createBot(strategyConfig.botToken);
        const message = buildTelegramMessage({ notification });
        const result = await bot.api.sendMessage(
          userConfig.chatId,
          message.text,
          {
            parse_mode: "HTML",
            reply_markup: message.replyMarkup,
            link_preview_options: message.linkPreviewOptions,
            disable_notification: message.disableNotification,
          },
        );

        return {
          success: true,
          externalId: String(result.message_id),
        };
      } catch (error) {
        const message = extractErrorMessage(error, "Unknown Telegram API error");
        return {
          success: false,
          error: `Failed to send Telegram message: ${message}`,
        };
      }
    },
  };
}

const telegramStrategy = createTelegramStrategy();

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

    // Register the Telegram strategy with our plugin metadata
    extensionPoint.addStrategy(telegramStrategy, pluginMetadata);
  },
});

export {
  telegramConfigSchemaV1,
  telegramUserConfigSchema,
  telegramStrategy,
  createTelegramStrategy,
};
