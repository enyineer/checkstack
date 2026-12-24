import {
  failureOfStatus,
  markdownMessageFormat,
  type NotificationThreadEvent,
  notificationStrategyExtensionPoint,
  omittedSubjectCount,
  stripUnsafeMarkdownLinks,
  toRichNotification,
  truncateText,
  type NotificationDeliveryResult,
  type NotificationDigestSendContext,
  type NotificationPayload,
  type NotificationSendContext,
  type NotificationStrategy,
  type RichNotification,
  type StrategyOAuthConfig,
} from "@checkstack/notification-backend-api";
import { SUBJECT_STATUS_EMOJI } from "@checkstack/notification-common";
import { z } from "zod";
import { createBackendPlugin, parseRetryAfter } from "@checkstack/backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { escapeTeamsMarkdown } from "./markdown";
import { buildDigestCard } from "./digest";
import {
  egressErrorText,
  defineForm,
  field,
  configString,
  Versioned,
  secret,
} from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Configuration Schemas
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin configuration for Microsoft Teams strategy.
 * Uses a Microsoft Entra ID app for OAuth authentication.
 */
const teamsConfigSchemaV1 = defineForm(
  z.object({
    tenantId: field.ui(
      configString({})
        .min(1)
        .max(255)
        .regex(/^[A-Za-z0-9._-]+$/, "Must be a tenant GUID or domain name"),
      {
        label: "Tenant ID",
        description: "Says which Microsoft organization the app belongs to: an ID or a domain name.",
        help: {
          summary: "Azure Portal > Microsoft Entra ID > Overview > Tenant ID, or your tenant's domain name.",
        },
        placeholder: "00000000-0000-0000-0000-000000000000",
        section: "app",
      },
    ),
    clientId: field.ui(configString({}).min(1).max(255), {
      label: "Client ID",
      description: "The ID of the app you registered for Checkstack in Microsoft Entra ID.",
      help: {
        summary: "Azure Portal > App registrations > your app > Overview > Application (client) ID.",
      },
      placeholder: "00000000-0000-0000-0000-000000000000",
      section: "app",
    }),
    clientSecret: field.ui(secret().max(4096), {
      label: "Client secret",
      description: "The value of a client secret of that app. Microsoft shows it once.",
      help: {
        summary:
          "Azure Portal > App registrations > your app > Certificates & secrets > New client secret. Copy the value, not the secret ID.",
      },
      section: "app",
    }),
  }),
  {
    sections: [
      {
        id: "app",
        title: "Microsoft Entra ID application",
        description: "The app registration Checkstack uses to message people in Microsoft Teams.",
      },
    ],
  },
).schema;

type TeamsConfig = z.infer<typeof teamsConfigSchemaV1>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = `
Checkstack signs in through an app that you register in Microsoft Entra ID.

## Register the app

1. Go to [Azure Portal](https://portal.azure.com/) > **Microsoft Entra ID**
2. Navigate to **App registrations** > **New registration**
3. Fill in the application details:
   - **Name**: Your notification bot name (e.g., "Checkstack Alerts")
   - **Supported account types**: Choose based on your tenant requirements
   - **Redirect URI**: Select "Web" and enter: \`{YOUR_BASE_URL}/api/notification/oauth/callback/teams\`
4. Click **Register**

## Set the API permissions

1. In your app registration, go to **API permissions**
2. Click **Add a permission** > **Microsoft Graph** > **Delegated permissions**
3. Add these permissions:
   - \`Chat.ReadWrite\` (to create and send to 1:1 chats)
   - \`User.Read\` (to get user information)
   - \`offline_access\` (for refresh tokens)
4. Click **Grant admin consent** if required by your organization

## Create a client secret

1. Go to **Certificates & secrets** > **Client secrets** > **New client secret**
2. Enter a description and choose an expiration period
3. Click **Add** and copy the secret value immediately (it won't be shown again)

## Enter the values

Copy the following values from your app registration:
- **Tenant ID**: Found in **Overview** > **Directory (tenant) ID**
- **Client ID**: Found in **Overview** > **Application (client) ID**
- **Client Secret**: The value you just created

## Limits of Teams delivery

- **No threads.** Teams one-to-one chat messages sent through Microsoft Graph cannot be replies, so an incident or maintenance update arrives as a new card whose title starts with \`Update:\` or \`Resolved:\`.
- **No Acknowledge button.** An interactive button (\`Action.Submit\`) needs a Microsoft Bot Framework bot to receive the click, which this integration is not. Cards carry a link button that opens the item in Checkstack instead, where you can acknowledge it.
- **Digests** are delivered as one Adaptive Card listing the held notifications.
`.trim();

const userInstructions = `
1. Click **Connect**
2. Sign in with your Microsoft work or school account
3. Review and accept the requested permissions
4. You'll be redirected back automatically

Once connected, you'll receive notifications as personal chat messages from the Checkstack bot in Microsoft Teams.

> **Note**: Make sure you're signed into the correct Microsoft account that has access to Microsoft Teams.
`.trim();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Microsoft Graph API Constants
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const GRAPH_API_BASE = "https://graph.microsoft.com/v1.0";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Adaptive Card Builder
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Adaptive Card text limits we enforce (the whole card must stay under ~28 KB). */
const TEAMS_LIMITS = {
  title: 300,
  body: 6000,
  factTitle: 100,
  factValue: 500,
  subjectsText: 3000,
  actionTitle: 100,
  maxFacts: 10,
} as const;

const CONTAINER_STYLE = {
  info: "accent",
  warning: "warning",
  critical: "attention",
} as const;

const TITLE_COLOR = {
  info: "accent",
  warning: "warning",
  critical: "attention",
} as const;

function subjectsMarkdown({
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
    const name = escapeTeamsMarkdown({ text: subject.name });
    const line = subject.url ? `- ${emoji} [${name}](${subject.url})` : `- ${emoji} ${name}`;
    if (used + line.length + 1 > TEAMS_LIMITS.subjectsText - 40) break;
    lines.push(line);
    used += line.length + 1;
    shown += 1;
  }
  const hidden = subjects.length - shown + omitted;
  if (hidden > 0) lines.push(`- _+${hidden} more_`);
  return lines.join("\n");
}

/** Title prefix that marks a follow-up message (no native threads in Teams chats). */
function threadTitlePrefix({
  event,
}: {
  event: NotificationThreadEvent | undefined;
}): string {
  if (event === "update") return "Update: ";
  if (event === "resolve") return "Resolved: ";
  return "";
}

/**
 * Build the Adaptive Card (schema 1.4) for a notification: a severity-colored
 * header container with the title and a severity / source / local-time line,
 * the markdown body, a FactSet of fields, the affected list, an optional image
 * and a link button. Titles, field values and names are markdown-escaped, only
 * http(s) links survive, and text is bounded so the card stays deliverable.
 */
function buildAdaptiveCard({
  notification,
  now,
}: {
  notification: NotificationPayload;
  now?: Date;
}): object {
  const rich = toRichNotification({ notification, now });
  // Teams chat messages cannot be threaded, so a follow-up reads as one by its
  // title instead.
  const prefix = threadTitlePrefix({ event: notification.thread?.event });
  const iso = rich.timestamp.toISOString();

  const bodyElements: object[] = [
    {
      type: "Container",
      style: CONTAINER_STYLE[rich.severity],
      bleed: true,
      items: [
        {
          type: "TextBlock",
          text: truncateText({
            text: `${rich.emoji} ${prefix}${escapeTeamsMarkdown({ text: rich.title })}`,
            max: TEAMS_LIMITS.title,
          }),
          weight: "bolder",
          size: "large",
          wrap: true,
          color: TITLE_COLOR[rich.severity],
        },
        {
          type: "TextBlock",
          text: [
            rich.severityLabel,
            ...(rich.source ? [escapeTeamsMarkdown({ text: rich.source })] : []),
            `{{DATE(${iso},SHORT)}} {{TIME(${iso})}}`,
          ].join(" · "),
          isSubtle: true,
          spacing: "none",
          size: "small",
          wrap: true,
        },
      ],
    },
  ];

  if (rich.body) {
    bodyElements.push({
      type: "TextBlock",
      text: truncateText({
        text: stripUnsafeMarkdownLinks({ markdown: rich.body }),
        max: TEAMS_LIMITS.body,
      }),
      wrap: true,
    });
  }

  if (rich.fields.length > 0) {
    bodyElements.push({
      type: "FactSet",
      facts: rich.fields.slice(0, TEAMS_LIMITS.maxFacts).map((f) => ({
        title: truncateText({
          text: escapeTeamsMarkdown({ text: f.name }),
          max: TEAMS_LIMITS.factTitle,
        }),
        value: truncateText({
          text: escapeTeamsMarkdown({ text: f.value }),
          max: TEAMS_LIMITS.factValue,
        }),
      })),
    });
  }

  if (rich.subjects.length > 0) {
    bodyElements.push(
      {
        type: "TextBlock",
        text: "Affected",
        weight: "bolder",
        spacing: "medium",
        wrap: true,
      },
      {
        type: "TextBlock",
        text: subjectsMarkdown({
          subjects: rich.subjects,
          omitted: omittedSubjectCount({ notification }),
        }),
        wrap: true,
        spacing: "small",
      },
    );
  }

  if (rich.imageUrl) {
    bodyElements.push({
      type: "Image",
      url: rich.imageUrl,
      altText: truncateText({ text: rich.title, max: 200 }),
      size: "stretch",
    });
  }

  const card: Record<string, unknown> = {
    type: "AdaptiveCard",
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    version: "1.4",
    fallbackText: truncateText({
      text: `${rich.emoji} ${rich.title}`,
      max: TEAMS_LIMITS.title,
    }),
    msteams: { width: "Full" },
    body: bodyElements,
  };

  if (rich.link) {
    card.actions = [
      {
        type: "Action.OpenUrl",
        title: truncateText({
          text: rich.link.label,
          max: TEAMS_LIMITS.actionTitle,
        }),
        url: rich.link.url,
        ...(rich.severity === "critical" ? { style: "destructive" } : {}),
      },
    ];
  }

  return card;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Teams Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** The `oid` and `name` claims of an unverified ID token (it came from the back-channel token exchange). */
function idTokenClaims({ idToken }: { idToken: unknown }): { oid?: string; name?: string } {
  if (typeof idToken !== "string") return {};
  const parts = idToken.split(".");
  if (parts.length !== 3) return {};
  try {
    const payload = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString()) as {
      oid?: unknown;
      name?: unknown;
    };
    return {
      ...(typeof payload.oid === "string" ? { oid: payload.oid } : {}),
      ...(typeof payload.name === "string" ? { name: payload.name } : {}),
    };
  } catch {
    return {};
  }
}

/**
 * Microsoft Teams notification strategy.
 * Sends notifications as personal chat messages via Microsoft Graph API.
 */
const teamsStrategy: NotificationStrategy<TeamsConfig> = {
  id: "teams",
  label: "Microsoft Teams",
  description: "Get notifications in Microsoft Teams chat",
  icon: "MessageSquareMore",

  config: new Versioned({
    version: 1,
    schema: teamsConfigSchemaV1,
  }),

  // Adaptive Card TextBlocks render a markdown subset: the body passes through.
  messageFormat: markdownMessageFormat,

  // Adaptive Card digests, an inline image, and the Microsoft account link.
  capabilities: {
    digest: true,
    images: true,
    oauth: true,
    maxBodyLength: TEAMS_LIMITS.body,
  },

  // OAuth-based resolution - users authenticate via Microsoft
  contactResolution: { type: "oauth-link" },

  adminInstructions,
  userInstructions,

  // OAuth configuration for the Microsoft identity platform. Every function
  // takes the strategy config as a typed object, so credentials and tenant
  // URLs derive from it with no module-scoped state.
  oauth: {
    client: ({ config }) => ({
      clientId: config.clientId ?? "",
      clientSecret: config.clientSecret ?? "",
    }),
    scopes: ["Chat.ReadWrite", "User.Read", "offline_access"],
    endpoints: ({ config }) => {
      // "common" works for multi-tenant Microsoft Entra ID apps
      const tenantId = config.tenantId ?? "common";
      return {
        authorizationUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`,
        tokenUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      };
    },
    parseTokenResponse: ({ response }) => {
      // The ID token carries the user's object ID (`oid`) and display name.
      const claims = idTokenClaims({ idToken: response.id_token });
      const externalId =
        claims.oid ?? (typeof response.sub === "string" ? response.sub : "");
      return {
        externalId,
        ...(claims.name ? { displayName: claims.name } : {}),
      };
    },
  } satisfies StrategyOAuthConfig<TeamsConfig>,

  async send(
    context: NotificationSendContext<TeamsConfig>,
  ): Promise<NotificationDeliveryResult> {
    return postCard({
      context,
      card: buildAdaptiveCard({ notification: context.notification }),
    });
  },

  async sendDigest(
    context: NotificationDigestSendContext<TeamsConfig>,
  ): Promise<NotificationDeliveryResult> {
    return postCard({
      context,
      card: buildDigestCard({ digest: context.digest }),
    });
  },
};

/**
 * Post one Adaptive Card to the user's 1:1 chat through Microsoft Graph.
 * Shared by `send` and `sendDigest`.
 */
async function postCard({
  context,
  card,
}: {
  context: {
    strategyConfig: TeamsConfig;
    logger: NotificationSendContext<TeamsConfig>["logger"];
  };
  card: object;
}): Promise<NotificationDeliveryResult> {
  const { strategyConfig, logger } = context;
  {
    if (!strategyConfig.clientId || !strategyConfig.clientSecret) {
      return {
        ok: false,
        failure: "permanent",
        error: "Microsoft Teams OAuth not configured",
      };
    }

    // Get the user's access token from context (provided by OAuth system)
    const oauthContext = context as unknown as {
      accessToken?: string;
      externalId?: string;
    };

    if (!oauthContext.accessToken) {
      return {
        ok: false,
        failure: "permanent",
        error: "User has not connected their Microsoft account",
      };
    }

    if (!oauthContext.externalId) {
      return {
        ok: false,
        failure: "permanent",
        error: "Could not determine user's Microsoft ID",
      };
    }

    try {
      // Step 1: Create or get the 1:1 chat with the user
      const chatResponse = await fetch(`${GRAPH_API_BASE}/chats`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${oauthContext.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chatType: "oneOnOne",
          members: [
            {
              "@odata.type": "#microsoft.graph.aadUserConversationMember",
              roles: ["owner"],
              "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${oauthContext.externalId}')`,
            },
          ],
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!chatResponse.ok) {
        const errorText = await chatResponse.text();
        logger.error("Failed to create/get Teams chat", {
          status: chatResponse.status,
          error: errorText.slice(0, 500),
        });
        return {
          ok: false,
          failure: failureOfStatus({ status: chatResponse.status }),
          error: `Failed to create Teams chat: ${chatResponse.status}`,
          ...(chatResponse.status === 429
            ? {
                retryAfterMs: parseRetryAfter({
                  headers: chatResponse.headers,
                  body: errorText,
                  nowMs: Date.now(),
                }),
              }
            : {}),
        };
      }

      const chatData = (await chatResponse.json()) as { id: string };
      const chatId = chatData.id;

      // Step 3: Send message to the chat
      const messageResponse = await fetch(
        `${GRAPH_API_BASE}/chats/${chatId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${oauthContext.accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            body: {
              contentType: "html",
              content: `<attachment id="adaptiveCard"></attachment>`,
            },
            attachments: [
              {
                id: "adaptiveCard",
                contentType: "application/vnd.microsoft.card.adaptive",
                content: JSON.stringify(card),
              },
            ],
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );

      if (!messageResponse.ok) {
        const errorText = await messageResponse.text();
        logger.error("Failed to send Teams message", {
          status: messageResponse.status,
          error: errorText.slice(0, 500),
        });
        return {
          ok: false,
          failure: failureOfStatus({ status: messageResponse.status }),
          error: `Failed to send Teams message: ${messageResponse.status}`,
          ...(messageResponse.status === 429
            ? {
                retryAfterMs: parseRetryAfter({
                  headers: messageResponse.headers,
                  body: errorText,
                  nowMs: Date.now(),
                }),
              }
            : {}),
        };
      }

      const messageData = (await messageResponse.json()) as { id: string };

      return {
        ok: true,
        externalId: messageData.id,
      };
    } catch (error) {
      const message = egressErrorText({ error });
      logger.error("Teams notification error", { error: message });
      return {
        ok: false,
        error: `Failed to send Teams notification: ${message}`,
      };
    }
  }
}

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

        // Register the Teams strategy with our plugin metadata
        extensionPoint.register(teamsStrategy);
      },
    });
  },
});

/**
 * Internal exports for the package's own unit tests. Not part of the plugin's
 * public API surface.
 * @internal
 */
export { teamsConfigSchemaV1, buildAdaptiveCard, TEAMS_LIMITS, teamsStrategy };
/** @internal */
export type { TeamsConfig };

export {buildDigestCard} from "./digest";