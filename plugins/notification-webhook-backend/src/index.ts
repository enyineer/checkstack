import { createWebhookFetch, markdownMessageFormat, notificationStrategyExtensionPoint, postJson, type NotificationDeliveryResult, type NotificationSendContext, type NotificationStrategy, type WebhookEgressOptions, validateWebhookUrl } from "@checkstack/notification-backend-api";
import { z } from "zod";
import {
  field,
  defineForm,
  configString,
  Versioned,
  secret,
} from "@checkstack/common";
import { createBackendPlugin } from "@checkstack/backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { buildWebhookPayload } from "./payload";
import { buildSignatureHeaders } from "./signing";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Admin-global config: just the request timeout (no shared credentials). */
const webhookConfigSchemaV1 = defineForm(
  z.object({
    timeoutSeconds: field
      .duration({
        label: "Request timeout",
        description: "How long to wait for the receiver before giving up",
        storedAs: "s",
        integer: true,
        presets: ["5s", "10s", "30s", "1m"],
        min: "1s",
        max: "1m",
        section: "delivery",
      })
      .default(10),
  }),
  {
    sections: [
      {
        id: "delivery",
        title: "Delivery",
        description: "How Checkstack calls your users' webhook endpoints.",
      },
    ],
  },
).schema;

type WebhookConfig = z.infer<typeof webhookConfigSchemaV1>;

/** Per-user config: the destination URL and an optional signing secret. */
const webhookUserConfigSchemaV1 = defineForm(
  z.object({
    url: field.ui(configString({}).url().max(2048), {
      label: "Webhook URL",
      description: "Webhook URL to POST notifications to (https recommended)",
      placeholder: "https://example.com/hooks/checkstack",
      section: "endpoint",
    }),
    signingSecret: field.ui(secret().max(1024).optional(), {
      label: "Signing secret",
      description:
        "Shared secret. When set, requests carry an HMAC-SHA256 signature header so your receiver can verify authenticity.",
      help: {
        summary: "Choose any long random string and configure the same value in your receiver.",
      },
      section: "endpoint",
    }),
  }),
  {
    sections: [
      {
        id: "endpoint",
        title: "Endpoint",
        description: "Where notifications are POSTed as JSON, and how your receiver can verify them.",
      },
    ],
  },
).schema;

type WebhookUserConfig = z.infer<typeof webhookUserConfigSchemaV1>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
## Generic outgoing webhooks

This channel lets each user register their own HTTPS endpoint. Checkstack POSTs a
JSON payload to that URL for every notification the user is subscribed to.

- Users configure their own URL (and optional signing secret) in their personal
  notification settings.
- URLs that resolve to the Checkstack server itself, to cloud-metadata or to
  link-local addresses are rejected. Other private addresses are allowed, so an
  endpoint in your own network works.
- Set a request **timeout** below.
`.trim();

const userInstructions = `
## Set up your webhook

1. Enter the **URL** of an HTTPS endpoint you control. Checkstack must be able to
   reach it.
2. Optionally set a **signing secret**. When set, each request includes an
   \`X-Checkstack-Signature\` header (\`sha256=<hmac>\`) computed over
   \`<timestamp>.<body>\`, plus an \`X-Checkstack-Timestamp\` header. Verify it
   with the same secret to confirm the request came from Checkstack.
3. The request body is a stable JSON envelope (\`version\`, \`type\`, \`title\`,
   \`body\`, \`importance\`, \`action\`, \`subjects\`, \`timestamp\`).

> **Note**: Addresses of the Checkstack server itself and cloud-metadata
> addresses are blocked. Other addresses in your own network work.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Build the Webhook strategy. `egress` is a test seam: production passes
 * nothing (real DNS + the pinned transport); tests inject a DNS / `fetch` stub
 * so they never touch the network.
 */
function createWebhookStrategy({
  egress = {},
}: {
  egress?: WebhookEgressOptions;
} = {}): NotificationStrategy<WebhookConfig, WebhookUserConfig, undefined, WebhookUserConfig> {
  return {
    id: "webhook",
    label: "Webhook",
    description: "Send notifications to a URL you choose",
    icon: "Webhook",

    config: new Versioned({
      version: 1,
      schema: webhookConfigSchemaV1,
    }),

    // The JSON body carries the platform's markdown as is; the receiver renders it.
    messageFormat: markdownMessageFormat,

    // Team endpoints, and the image URL travels in the payload.
    capabilities: { team: true, images: true },

    contactResolution: { type: "user-config", field: "url" },

    userConfig: new Versioned({
      version: 1,
      schema: webhookUserConfigSchemaV1,
    }),

    adminInstructions,
    userInstructions,

    // A team can point its alerts at a shared endpoint (same fields as a
    // person's webhook; `send` reads them from `userConfig`).
    team: {
      address: new Versioned({ version: 1, schema: webhookUserConfigSchemaV1 }),
      describe: ({ address }) => {
        // The path carries the token: show only the host.
        try {
          return new URL(address.url).host;
        } catch {
          return "(invalid URL)";
        }
      },
      toRecipient: ({ address }) => ({ contact: address.url, userConfig: address }),
      instructions:
        "Enter the URL of the endpoint that should receive the team's alerts as JSON. A verification code is POSTed there first; read it from the request body.",
    },

    async send(
      context: NotificationSendContext<WebhookConfig, WebhookUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { contact, userConfig, notification, strategyConfig, logger } =
        context;

      // `contact` is the resolved `url` field (contactResolution), but guard
      // against an empty/missing URL explicitly.
      const url = contact || userConfig?.url;
      if (!url) {
        return {
          ok: false,
          failure: "permanent",
          error: "No webhook URL configured.",
        };
      }

      // SSRF guard: reject URLs that resolve to internal/reserved addresses
      // BEFORE dispatching. Reuses the platform egress guard.
      const validation = await validateWebhookUrl({
        url,
        lookupFn: egress.lookupFn,
      });
      if (!validation.ok) {
        logger.warn(`Blocked webhook delivery to ${url}: ${validation.error}`);
        return { ok: false, error: validation.error };
      }

      const payload = buildWebhookPayload({ notification });
      // Sign the exact bytes postJson will serialize (it JSON.stringifies the
      // same object, so this string matches what is sent on the wire).
      const rawBody = JSON.stringify(payload);
      const timestampSeconds = Math.floor(Date.now() / 1000);
      const signatureHeaders = buildSignatureHeaders({
        secret: userConfig?.signingSecret,
        rawBody,
        timestampSeconds,
      });

      const result = await postJson({
        url,
        body: payload,
        headers: {
          "User-Agent": "Checkstack-Webhook/1.0",
          ...signatureHeaders,
        },
        timeoutMs: strategyConfig.timeoutSeconds * 1000,
        // Pinned to the validated IP (no DNS-rebind window) and fails closed on
        // any 3xx, so a receiver cannot redirect us at an internal host.
        fetchImpl: createWebhookFetch({ logger, ...egress }),
        serviceName: "Webhook",
        logger,
      });

      if (!result.ok) {
        return { ok: false, error: result.error, failure: result.failure, retryAfterMs: result.retryAfterMs };
      }
      return { ok: true };
    },
  };
}

const webhookStrategy = createWebhookStrategy();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        const extensionPoint = env.getExtensionPoint(
          notificationStrategyExtensionPoint,
        );
        extensionPoint.register(webhookStrategy);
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
  webhookConfigSchemaV1,
  webhookUserConfigSchemaV1,
  webhookStrategy,
  createWebhookStrategy,
};
/** @internal */
export type { WebhookConfig, WebhookUserConfig };
