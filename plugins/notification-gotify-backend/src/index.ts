import { buildPlainTextMessage, createWebhookFetch, notificationStrategyExtensionPoint, plainTextMessageFormat, postJson, toRichNotification, truncateText, type NotificationDeliveryResult, type NotificationSendContext, type NotificationStrategy, type WebhookEgressOptions, urlHostForLog, validateWebhookUrl } from "@checkstack/notification-backend-api";
import {
  defineForm,
  field,
  configString,
  Versioned,
  secret,
} from "@checkstack/common";
import { z } from "zod";
import { createBackendPlugin } from "@checkstack/backend-api";
import { pluginMetadata } from "./plugin-metadata";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Gotify strategy.
 * Admins configure the Gotify server URL.
 */
const gotifyConfigSchemaV1 = defineForm(
  z.object({
    serverUrl: field.ui(configString({}).url().max(2048), {
      label: "Server URL",
      description: "The address you open Gotify with, for example https://gotify.example.com.",
      help: {
        summary: "The address you open Gotify at in the browser. Checkstack must be able to reach it.",
      },
      placeholder: "https://gotify.example.com",
      section: "server",
    }),
  }),
  {
    sections: [
      {
        id: "server",
        title: "Gotify server",
        description: "The Gotify server that delivers push messages to your users.",
      },
    ],
  },
).schema;

type GotifyConfig = z.infer<typeof gotifyConfigSchemaV1>;

/**
 * User configuration for Gotify - users provide their app token.
 */
const gotifyUserConfigSchema = defineForm(
  z.object({
    appToken: field.ui(secret().max(512), {
      label: "Application token",
      description: "The token of the app you created for Checkstack in Gotify, under Apps.",
      help: {
        summary: "In the Gotify web UI open Apps > Create Application, then copy the token shown for it.",
      },
      section: "account",
    }),
  }),
  {
    sections: [
      {
        id: "account",
        title: "Your Gotify app",
        description: "The Gotify application that receives your notifications.",
      },
    ],
  },
).schema;

type GotifyUserConfig = z.infer<typeof gotifyUserConfigSchema>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
1. Deploy a [Gotify server](https://gotify.net/) or use one you have
2. Enter its address in **Server URL**, for example \`https://gotify.example.com\`
3. Users will create their own application tokens in the Gotify web UI

> **Note**: Checkstack must be able to reach this address.
`.trim();

const userInstructions = `
1. Log into your organization's Gotify server
2. Go to the **Apps** tab in the web interface
3. Click **Create Application**
4. Give it a name (e.g., "Checkstack Notifications")
5. Copy the generated **Token** and paste it into **Application token**

> **Tip**: You can customize the app icon in Gotify for easy identification.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Priority Mapping
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Maps notification importance to Gotify priority.
 * Gotify priorities: 0=min, 1-3=low, 4-7=normal, 8-10=high
 */
function mapImportanceToPriority(
  importance: "info" | "warning" | "critical",
): number {
  const priorityMap: Record<string, number> = {
    info: 5, // Normal
    warning: 7, // High-normal
    critical: 10, // Highest
  };
  return priorityMap[importance];
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Gotify Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Gotify notification strategy using REST API.
 *
 * `egress` is a test seam: production passes nothing (real DNS + the pinned
 * transport); tests inject a DNS / `fetch` stub so they never touch the network.
 */
function createGotifyStrategy({
  egress = {},
}: {
  egress?: WebhookEgressOptions;
} = {}): NotificationStrategy<GotifyConfig, GotifyUserConfig> {
  return {
    id: "gotify",
    label: "Gotify",
    description: "Get notifications on your Gotify server",
    icon: "Bell",

    config: new Versioned({
      version: 1,
      schema: gotifyConfigSchemaV1,
    }),

    // User-config resolution - users enter their app token
    // Gotify messages are plain text.
    messageFormat: plainTextMessageFormat,

    // A bounded message with an optional big image.
    capabilities: { images: true, maxBodyLength: GOTIFY_MAX_MESSAGE_LENGTH },

    contactResolution: { type: "user-config", field: "appToken" },

    userConfig: new Versioned({
      version: 1,
      schema: gotifyUserConfigSchema,
    }),

    adminInstructions,
    userInstructions,

    async send(
      context: NotificationSendContext<GotifyConfig, GotifyUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, notification, strategyConfig, logger } = context;

      if (!strategyConfig.serverUrl) {
        return {
          ok: false,
          failure: "permanent",
          error: "Gotify server URL not configured",
        };
      }

      if (!userConfig?.appToken) {
        return {
          ok: false,
          failure: "permanent",
          error: "User has not configured their Gotify app token",
        };
      }

      // Gotify treats `message` as plain text, so use the shared plain-text
      // rendering: body, facts, affected list (with URLs), and a
      // severity / source / time line. The link is carried by the click action
      // below, but is also kept in the text for clients that ignore extras.
      const rich = toRichNotification({ notification });
      const message = truncateText({
        text: buildPlainTextMessage({ notification }),
        max: GOTIFY_MAX_MESSAGE_LENGTH,
      });

      const extras: Record<string, unknown> = {};
      const clientNotification: Record<string, unknown> = {};
      if (rich.link) clientNotification.click = { url: rich.link.url };
      if (rich.imageUrl) clientNotification.bigImageUrl = rich.imageUrl;
      if (Object.keys(clientNotification).length > 0) {
        extras["client::notification"] = clientNotification;
      }

      // Build request URL with token
      const serverUrl = strategyConfig.serverUrl.replace(/\/$/, "");
      const url = `${serverUrl}/message?token=${encodeURIComponent(userConfig.appToken)}`;

      // SSRF guard: the Gotify server URL is user-supplied. Reject it up front if
      // it resolves to an internal/reserved address, and refuse redirects below so
      // a server cannot 3xx us at an internal host past this pre-flight.
      const validation = await validateWebhookUrl({
        url,
        lookupFn: egress.lookupFn,
      });
      if (!validation.ok) {
        logger.warn(
          `Blocked Gotify delivery to ${urlHostForLog({ url: serverUrl })}: ${validation.error}`,
        );
        return { ok: false, failure: validation.failure, error: validation.error };
      }

      // Send to Gotify
      const result = await postJson({
        url,
        body: {
          title: truncateText({ text: notification.title, max: GOTIFY_MAX_TITLE_LENGTH }),
          message,
          priority: mapImportanceToPriority(notification.importance),
          extras: Object.keys(extras).length > 0 ? extras : undefined,
        },
        // Pinned to the validated IP (no DNS-rebind window) and fails closed on
        // any 3xx, so a receiver cannot redirect us at an internal host.
        fetchImpl: createWebhookFetch({ logger, ...egress }),
        serviceName: "Gotify",
        logger,
      });
      if (!result.ok) {
        return { ok: false, error: result.error, failure: result.failure, retryAfterMs: result.retryAfterMs };
      }
      // The push was accepted; an unreadable answer only means no message id.
      const body = gotifyMessageSchema.safeParse(
        await result.response.json().catch(() => {}),
      );
      return {
        ok: true,
        externalId: body.success ? String(body.data.id) : undefined,
      };
    },
  };
}

/** The created message Gotify answers with. */
const gotifyMessageSchema = z.object({ id: z.number() });

/** Gotify itself has no hard cap; bound the text so a huge body cannot bloat the push. */
const GOTIFY_MAX_MESSAGE_LENGTH = 4000;
const GOTIFY_MAX_TITLE_LENGTH = 250;

const gotifyStrategy = createGotifyStrategy();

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

        // Register the Gotify strategy with our plugin metadata
        extensionPoint.register(gotifyStrategy);
      },
    });
  },
});

/**
 * Internal exports for the package's own unit tests. Not part of the plugin's
 * public API surface.
 * @internal
 */
export {
  gotifyConfigSchemaV1,
  gotifyUserConfigSchema,
  mapImportanceToPriority,
  gotifyStrategy,
  createGotifyStrategy,
};
/** @internal */
export type { GotifyConfig, GotifyUserConfig };
