import {
  createBackendPlugin,
  type NotificationStrategy,
  Versioned,
  configString,
  secret,
} from "@checkstack/backend-api";
import {
  notificationStrategyExtensionPoint,
  buildPlainTextMessage,
  toRichNotification,
  createWebhookFetch,
  validateWebhookUrl,
  type WebhookEgressOptions,
} from "@checkstack/notification-backend";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { extractErrorMessage } from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Admin Configuration Schema
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Backstage configuration schema with versioning support.
 * Admins configure the Backstage instance URL and access token.
 */
const backstageConfigSchemaV1 = z.object({
  baseUrl: configString({})
    .url()
    .max(2048)
    .optional()
    .describe(
      "Backstage instance base URL (e.g., https://backstage.example.com)",
    ),
  token: secret()
    .max(4096)
    .optional()
    .describe("Backstage API access token for external service authentication"),
  defaultEntityPrefix: configString({})
    .max(256)
    .optional()
    .default("user:default/")
    .describe("Default entity prefix for user mapping (e.g., user:default/)"),
});

type BackstageConfig = z.infer<typeof backstageConfigSchemaV1>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// User Configuration Schema
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Per-user configuration for Backstage notifications.
 * Users can specify their entity reference in Backstage.
 */
const userConfigSchemaV1 = z.object({
  entityRef: configString({})
    .max(512)
    .optional()
    .describe("Your Backstage entity reference (e.g., user:default/john.doe)"),
});

type BackstageUserConfig = z.infer<typeof userConfigSchemaV1>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
## Backstage Configuration

Connect Checkstack to your Backstage instance to forward notifications.

### Prerequisites

1. Your Backstage instance must have the **notifications plugin** installed
2. You need to enable **external access** for the notifications API

### Setup Steps

1. Enable external service access in your Backstage instance
2. Generate a static access token (see [Backstage docs](https://backstage.io/docs/auth/service-to-service-auth))
3. Enter your Backstage instance URL (e.g., \`https://backstage.example.com\`)
4. Paste the access token in the **Token** field

> **Note**: The default entity prefix is used when users don't specify their own entity reference.
`.trim();

const userInstructions = `
## Connect to Backstage

Receive Checkstack notifications in your Backstage notification inbox.

### Find Your Entity Reference

Your entity reference is how Backstage identifies you. It typically follows the format:
- \`user:default/your.username\`
- \`user:default/your-email\`

You can find this in your Backstage profile or catalog.

> **Tip**: If you leave this blank, the system will try to use your email with the default prefix.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Severity Mapping
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Maps Checkstack importance levels to Backstage severity levels.
 */
function mapImportanceToSeverity(
  importance: "info" | "warning" | "critical",
): "low" | "normal" | "high" | "critical" {
  switch (importance) {
    case "info": {
      return "normal";
    }
    case "warning": {
      return "high";
    }
    case "critical": {
      return "critical";
    }
    default: {
      return "normal";
    }
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Backstage Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Build the Backstage strategy. `egress` is a test seam: production passes
 * nothing (real DNS + the pinned transport); tests inject a DNS / `fetch` stub
 * so they never touch the network.
 */
function createBackstageStrategy({
  egress = {},
}: {
  egress?: WebhookEgressOptions;
} = {}): NotificationStrategy<BackstageConfig, BackstageUserConfig, undefined> {
  return {
    id: "backstage",
    label: "Backstage",
    description: "Send notifications to your Backstage developer portal",
    icon: "LayoutDashboard",

    config: new Versioned({
      version: 1,
      schema: backstageConfigSchemaV1,
    }),

    userConfig: new Versioned({
      version: 1,
      schema: userConfigSchemaV1,
    }),

    // A user without a saved entity ref is still reached through the
    // email-derived ref in `send`, so the platform must not skip them.
    contactResolution: {
      type: "user-config",
      field: "entityRef",
      fallbackToEmail: true,
    },

    adminInstructions,
    userInstructions,

    async send({
      contact,
      notification,
      strategyConfig,
      userConfig,
      user,
      logger,
    }) {
      // Validate required admin config
      if (!strategyConfig.baseUrl || !strategyConfig.token) {
        return {
          success: false,
          error:
            "Backstage is not configured. Please configure baseUrl and token.",
        };
      }

      // Determine the entity reference
      let entityRef = userConfig?.entityRef;

      // Fallback: construct from email using default prefix
      if (!entityRef && user.email) {
        const prefix = strategyConfig.defaultEntityPrefix ?? "user:default/";
        // Convert email to entity-safe format (replace @ and . with common patterns)
        const emailPart = user.email.split("@")[0]?.toLowerCase() ?? "";
        entityRef = `${prefix}${emailPart}`;
      }

      // Still no entity ref? Use the contact as-is (might be set by system)
      if (!entityRef) {
        entityRef = contact;
      }

      if (!entityRef) {
        return {
          success: false,
          error: "No Backstage entity reference configured for this user.",
        };
      }

      // Build the notification payload. Backstage's notifications plugin only
      // accepts a single description string and a single link, so the shared
      // plain-text rendering (body, facts, affected list, severity / source /
      // time) becomes the description and the safe action link the `link`.
      const rich = toRichNotification({ notification });
      const description = buildPlainTextMessage({
        notification,
        includeLink: false,
      });

      const payload = {
        recipients: {
          type: "entity" as const,
          entityRef,
        },
        payload: {
          title: notification.title,
          description,
          ...(rich.link && { link: rich.link.url }),
          severity: mapImportanceToSeverity(notification.importance),
          ...(notification.type && { topic: notification.type }),
        },
      };

      // Send to Backstage
      const url = `${strategyConfig.baseUrl.replace(
        /\/$/,
        "",
      )}/api/notifications/notifications`;

      // SSRF guard: `baseUrl` is a configured arbitrary host. Reject it up front if
      // it resolves to an internal/reserved address, and refuse redirects below so
      // the server cannot 3xx us at an internal host past this pre-flight.
      const validation = await validateWebhookUrl({
        url,
        lookupFn: egress.lookupFn,
      });
      if (!validation.ok) {
        logger?.warn?.(
          `Blocked Backstage delivery to ${url}: ${validation.error}`,
        );
        return { success: false, error: validation.error };
      }

      try {
        logger?.debug?.("Sending notification to Backstage", {
          url,
          entityRef,
          title: notification.title,
        });

        // Pinned to the validated IP (no DNS-rebind window) and fails closed on
        // any 3xx, so the server cannot redirect us at an internal host.
        const webhookFetch = createWebhookFetch({ logger, ...egress });
        const response = await webhookFetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${strategyConfig.token}`,
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errorText = await response.text();
          logger?.error?.("Backstage API error", {
            status: response.status,
            error: errorText,
          });
          return {
            success: false,
            error: `Backstage API error: ${response.status} - ${errorText}`,
          };
        }

        // Try to extract notification ID from response
        let externalId: string | undefined;
        try {
          const result = (await response.json()) as { id?: string };
          externalId = result.id;
        } catch {
          // Response might not be JSON, that's ok
        }

        logger?.info?.("Notification sent to Backstage", {
          entityRef,
          externalId,
        });

        return {
          success: true,
          ...(externalId && { externalId }),
        };
      } catch (error) {
        logger?.error?.("Failed to send notification to Backstage", {
          error: extractErrorMessage(error),
        });
        return {
          success: false,
          error: extractErrorMessage(error),
        };
      }
    },
  };
}

const backstageStrategy = createBackstageStrategy();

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

        // Register the Backstage strategy with our plugin metadata
        extensionPoint.register(backstageStrategy);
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
  backstageConfigSchemaV1,
  userConfigSchemaV1,
  mapImportanceToSeverity,
  backstageStrategy,
  createBackstageStrategy,
};
/** @internal */
export type { BackstageConfig, BackstageUserConfig };
