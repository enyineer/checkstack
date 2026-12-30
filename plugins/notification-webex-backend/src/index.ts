import { failureOfStatus, markdownMessageFormat, notificationStrategyExtensionPoint, type NotificationDeliveryResult, type NotificationSendContext, type NotificationStrategy } from "@checkstack/notification-backend-api";
import { z } from "zod";
import {
  createBackendPlugin,
  parseRetryAfter,
  boundedFetch,
} from "@checkstack/backend-api";
import { buildWebexMarkdown, WEBEX_MAX_MARKDOWN_BYTES } from "./message";
import { pluginMetadata } from "./plugin-metadata";
import {
  egressErrorText,
  defineForm,
  field,
  Versioned,
  secret,
} from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Webex strategy.
 * Bot tokens are long-lived (100+ years) so no refresh is needed.
 */
const webexConfigSchemaV1 = defineForm(
  z.object({
    botToken: field.ui(secret().max(4096), {
      label: "Bot access token",
      description: "The token developer.webex.com shows once when you create the bot.",
      help: {
        summary:
          "On developer.webex.com open My Webex Apps, create a bot and copy its Bot Access Token. It is shown only once.",
      },
      section: "bot",
    }),
  }),
  {
    sections: [
      {
        id: "bot",
        title: "Webex bot",
        description: "The bot that sends direct messages to your users.",
      },
    ],
  },
).schema;

type WebexConfig = z.infer<typeof webexConfigSchemaV1>;

/**
 * User configuration for Webex - users provide their Person ID for direct messages.
 */
const webexUserConfigSchema = defineForm(
  z.object({
    personId: field.ui(z.string().min(1).max(512), {
      label: "Person ID",
      description: "Says who you are to the bot. Your notifications arrive as its direct messages.",
      help: {
        summary:
          "Look it up on developer.webex.com with the People API (GET /people/me while signed in), or ask your admin.",
      },
      section: "account",
    }),
  }),
  {
    sections: [
      {
        id: "account",
        title: "Your Webex account",
        description: "The Webex account that receives your notifications as direct messages.",
      },
    ],
  },
).schema;

type WebexUserConfig = z.infer<typeof webexUserConfigSchema>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
1. Go to [developer.webex.com](https://developer.webex.com/) and sign in
2. Navigate to **My Webex Apps** > **Create a New App** > **Create a Bot**
3. Fill in the bot details:
   - **Bot Name**: Your notification bot name (e.g., "Checkstack Alerts")
   - **Bot Username**: A unique username
   - **Icon**: Upload an icon or use default
   - **Description**: Brief description of the bot
4. Click **Create Bot**
5. Copy the **Bot Access Token**. It is shown only once.

> **Important**: Bot tokens are long-lived (100+ years) but can only be viewed once. Store it securely.
`.trim();

const userInstructions = `
1. Open your Webex app and start a chat with your organization's notification bot
2. Send any message to the bot (this creates the 1:1 space)
3. To find your Person ID, use one of these methods:

**Method 1: Webex Developer Portal**
- Go to [developer.webex.com/docs/api/v1/people/get-my-own-details](https://developer.webex.com/docs/api/v1/people/get-my-own-details)
- Click "Run". Your Person ID is in the response

**Method 2: Ask your admin**
- Your Webex admin can look up your Person ID in the admin console

4. Enter it in **Person ID** and save

> **Note**: You must have messaged the bot at least once before notifications can be sent.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Webex Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const WEBEX_API_BASE = "https://webexapis.com/v1";

/**
 * Webex notification strategy.
 * Sends notifications as direct messages via the Webex Messages API.
 */
const webexStrategy: NotificationStrategy<WebexConfig, WebexUserConfig> = {
  id: "webex",
  label: "Webex",
  description: "Get notifications in Webex chat",
  icon: "MessageSquare",

  config: new Versioned({
    version: 1,
    schema: webexConfigSchemaV1,
  }),

  // Webex messages are sent as markdown.
  messageFormat: markdownMessageFormat,

  // Plain direct messages: no digest, buttons, teams, threads or images.
  capabilities: { maxBodyLength: WEBEX_MAX_MARKDOWN_BYTES },

  // User-config resolution - users enter their Person ID
  contactResolution: { type: "user-config", field: "personId" },

  userConfig: new Versioned({
    version: 1,
    schema: webexUserConfigSchema,
  }),

  adminInstructions,
  userInstructions,

  async send(
    context: NotificationSendContext<WebexConfig, WebexUserConfig>,
  ): Promise<NotificationDeliveryResult> {
    const { userConfig, notification, strategyConfig } = context;

    if (!strategyConfig.botToken) {
      return {
        ok: false,
        failure: "permanent",
        error: "Webex bot token not configured",
      };
    }

    if (!userConfig?.personId) {
      return {
        ok: false,
        failure: "permanent",
        error: "User has not configured their Webex Person ID",
      };
    }

    try {
      const markdown = buildWebexMarkdown({ notification });

      // Send message via Webex API
      const response = await boundedFetch(`${WEBEX_API_BASE}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${strategyConfig.botToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          toPersonId: userConfig.personId,
          markdown,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        const errorText = await response.text();
        return {
          ok: false,
          failure: failureOfStatus({ status: response.status }),
          error: `Webex API error (${response.status}): ${errorText.slice(
            0,
            200,
)}`,
          ...(response.status === 429
            ? {
                retryAfterMs: parseRetryAfter({
                  headers: response.headers,
                  body: errorText,
                  nowMs: Date.now(),
                }),
              }
            : {}),
        };
      }

      const result = (await response.json()) as { id?: string };

      return {
        ok: true,
        externalId: result.id,
      };
    } catch (error) {
      const message = egressErrorText({ error });
      return {
        ok: false,
        error: `Failed to send Webex message: ${message}`,
      };
    }
  },
};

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

        // Register the Webex strategy with our plugin metadata
        extensionPoint.register(webexStrategy);
      },
    });
  },
});

export { webexConfigSchemaV1, webexUserConfigSchema, webexStrategy };
