import { notificationStrategyExtensionPoint, postJson, type NotificationDeliveryResult, type NotificationSendContext, type NotificationStrategy } from "@checkstack/notification-backend-api";
import { defineForm, field } from "@checkstack/common";
import { z } from "zod";
import { createBackendPlugin, Versioned, secret } from "@checkstack/backend-api";
import { buildPushoverParams, PUSHOVER_LIMITS, pushoverMessageFormat } from "./request";
import { pluginMetadata } from "./plugin-metadata";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Pushover strategy.
 * Admins register an app at pushover.net and provide the API token.
 */
const pushoverConfigSchemaV1 = defineForm(
  z.object({
    apiToken: field.ui(secret().max(512), {
      label: "API token",
      description: "Pushover application API token",
      help: {
        summary:
          "On pushover.net choose Create an Application/API Token, then copy the API Token/Key of the new application.",
      },
      section: "application",
    }),
  }),
  {
    sections: [
      {
        id: "application",
        title: "Pushover application",
        description: "One Pushover application shared by all users. Each user adds their own user key.",
      },
    ],
  },
).schema;

type PushoverConfig = z.infer<typeof pushoverConfigSchemaV1>;

/**
 * User configuration for Pushover - users provide their user key.
 */
const pushoverUserConfigSchema = defineForm(
  z.object({
    userKey: field.ui(secret().max(512), {
      label: "User key",
      description: "Pushover user key",
      help: {
        summary: "Shown at the top right of your pushover.net dashboard as Your User Key.",
      },
      section: "account",
    }),
  }),
  {
    sections: [
      {
        id: "account",
        title: "Your Pushover account",
        description: "The Pushover account that receives your notifications.",
      },
    ],
  },
).schema;

type PushoverUserConfig = z.infer<typeof pushoverUserConfigSchema>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
## Register a Pushover Application

1. Go to [Pushover](https://pushover.net/) and sign in
2. Scroll to the bottom and click **Create an Application/API Token**
3. Fill in the application details:
   - **Name**: e.g., "Checkstack Notifications"
   - **Type**: Application
   - **Description**: (optional)
4. Click **Create Application**
5. Copy the **API Token/Key** and paste it in the field above

> **Note**: The API token is shared across all users. Each user provides their own User Key.
`.trim();

const userInstructions = `
## Get Your Pushover User Key

1. Go to [Pushover](https://pushover.net/) and sign in (or create an account)
2. Your **User Key** is displayed on the main page after login
3. Copy the key and paste it in the field above

> **Tip**: Make sure you have the Pushover app installed on your device to receive notifications.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Pushover API Constants
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const PUSHOVER_API_URL = "https://api.pushover.net/1/messages.json";

// Emergency priority parameters
const EMERGENCY_RETRY_SECONDS = 60; // Retry every 60 seconds
const EMERGENCY_EXPIRE_SECONDS = 3600; // Expire after 1 hour

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Pushover Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Pushover notification strategy using REST API.
 */
const pushoverStrategy: NotificationStrategy<
  PushoverConfig,
  PushoverUserConfig
> = {
  id: "pushover",
  label: "Pushover",
  description: "Get notifications in the Pushover app",
  icon: "Smartphone",

  config: new Versioned({
    version: 1,
    schema: pushoverConfigSchemaV1,
  }),

  // Pushover renders a small HTML subset (`html: 1`).
  messageFormat: pushoverMessageFormat,

  // A push message: a bounded body, and emergency priority for pages.
  capabilities: { maxBodyLength: PUSHOVER_LIMITS.message },

  // User-config resolution - users enter their user key
  contactResolution: { type: "user-config", field: "userKey" },

  userConfig: new Versioned({
    version: 1,
    schema: pushoverUserConfigSchema,
  }),

  adminInstructions,
  userInstructions,

  async send(
    context: NotificationSendContext<PushoverConfig, PushoverUserConfig>,
  ): Promise<NotificationDeliveryResult> {
    const { userConfig, notification, strategyConfig, logger } = context;

    if (!strategyConfig.apiToken) {
      return {
        success: false,
        failure: "permanent",
        error: "Pushover API token not configured",
      };
    }

    if (!userConfig?.userKey) {
      return {
        success: false,
        failure: "permanent",
        error: "User has not configured their Pushover user key",
      };
    }

    const params = buildPushoverParams({ notification });
    const priority = params.priority;

    // Build request body
    const body: Record<string, string | number> = {
      token: strategyConfig.apiToken,
      user: userConfig.userKey,
      ...params,
    };

    // Emergency priority requires retry and expire parameters
    if (priority === 2) {
      body.retry = EMERGENCY_RETRY_SECONDS;
      body.expire = EMERGENCY_EXPIRE_SECONDS;
    }

    // Send to Pushover
    const apiResult = await postJson({
      url: PUSHOVER_API_URL,
      body,
      serviceName: "Pushover",
      logger,
    });
    if (!apiResult.ok) {
      return {
        success: false,
        error: apiResult.error,
        failure: apiResult.failure,
        retryAfterMs: apiResult.retryAfterMs,
      };
    }

    const result = (await apiResult.response.json()) as {
      status: number;
      request: string;
      receipt?: string;
    };

    if (result.status !== 1) {
      return {
        success: false,
        error: "Pushover API returned error status",
      };
    }

    return {
      success: true,
      externalId: result.receipt ?? result.request,
    };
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

        // Register the Pushover strategy with our plugin metadata
        extensionPoint.register(pushoverStrategy);
      },
    });
  },
});

/**
 * Internal exports for the package's own unit tests. Not part of the plugin's
 * public API surface — consumers must depend on the plugin entrypoint, not
 * these helpers.
 * @internal
 */
export {
  pushoverConfigSchemaV1,
  pushoverUserConfigSchema,
  pushoverStrategy,
  PUSHOVER_API_URL,
  EMERGENCY_RETRY_SECONDS,
  EMERGENCY_EXPIRE_SECONDS,
};
/** @internal */
export type { PushoverConfig, PushoverUserConfig };

export {mapImportanceToPriority} from "./request";