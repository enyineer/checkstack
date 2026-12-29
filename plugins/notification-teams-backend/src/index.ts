import {
  markdownMessageFormat,
  type NotificationThreadEvent,
  notificationStrategyExtensionPoint,
  omittedSubjectCount,
  stripUnsafeMarkdownLinks,
  toRichDigest,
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
import { createBackendPlugin } from "@checkstack/backend-api";
import { readTokenClaims, sendCardToUser } from "./bot-api";
import { pluginMetadata } from "./plugin-metadata";
import { escapeTeamsMarkdown } from "./markdown";
import { buildDigestCard } from "./digest";
import {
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
 * One Microsoft Entra ID app is both the sign-in and the bot.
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
        title: "Microsoft app",
        description: "The app registration of the bot that messages people in Microsoft Teams.",
      },
    ],
  },
).schema;

type TeamsConfig = z.infer<typeof teamsConfigSchemaV1>;

const TEAMS_STRATEGY_ID = "teams";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Instructions
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminInstructions = ({
  publicBaseUrl,
}: {
  publicBaseUrl: string | undefined;
}): string => `
Checkstack messages people in Microsoft Teams as a bot. You need three things: an app registration, an Azure Bot that uses it, and a Teams app that brings the bot to your people.

## 1. Register the app

1. Open the [Azure Portal](https://portal.azure.com/) > **Microsoft Entra ID** > **App registrations** > **New registration**
2. Enter a name, for example "Checkstack Alerts", and choose **Accounts in this organizational directory only**
3. Under **Redirect URI**, choose **Web** and enter: \`${publicBaseUrl ?? "https://your-checkstack-url"}/api/notification/oauth/${pluginMetadata.pluginId}.${TEAMS_STRATEGY_ID}/callback\`
4. Click **Register**
5. Open **Certificates & secrets** > **New client secret** and copy the secret value (Microsoft shows it once)

The app needs no extra API permissions. People sign in only to tell Checkstack who they are.

## 2. Create the bot

1. In the Azure Portal, create an **Azure Bot**
2. Choose **Single Tenant** and **Use existing app registration**, and enter the client ID from step 1
3. Open the bot's **Channels** and add **Microsoft Teams**

The bot needs no messaging endpoint: it only sends.

## 3. Install the Teams app

1. In the [Teams Developer Portal](https://dev.teams.microsoft.com/), create an app and add a **Bot** with the client ID from step 1 and the scope **Personal**
2. Publish the app to your organization and approve it in the Teams admin center
3. Install it for everyone who should get notifications, for example with a Teams **setup policy**

Teams refuses messages to a person who does not have the app. The delivery log then says so.

## 4. Enter the values

- **Tenant ID**: **Overview** > **Directory (tenant) ID**
- **Client ID**: **Overview** > **Application (client) ID**
- **Client Secret**: the value from step 1

Then ask each person to click **Connect** in their notification settings.

## Limits of Teams delivery

- **No threads.** Teams one-to-one chats have no replies, so an incident or maintenance update arrives as a new card whose title starts with \`Update:\` or \`Resolved:\`.
- **No Acknowledge button.** Cards carry a link button that opens the item in Checkstack, where you can acknowledge it.
- **Digests** are delivered as one Adaptive Card listing the held notifications.
`.trim();

const userInstructions = `
1. Click **Connect**
2. Sign in with your Microsoft work or school account
3. You'll be redirected back automatically

Once connected, you'll receive notifications as personal chat messages from the Checkstack bot in Microsoft Teams.

> **Note**: The Checkstack app must be installed for you in Teams. If the test notification says it is not, ask your administrator to install it.
`.trim();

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

/** What an ID token says about the person who signed in. */
const idTokenClaimsSchema = z.object({
  /** The person's object id in the tenant. */
  oid: z.string().min(1).max(128),
  name: z.unknown(),
});

/**
 * Microsoft Teams notification strategy.
 * Sends notifications as personal chat messages from the channel's bot. The
 * Microsoft sign-in only proves which person a Checkstack user is.
 */
const teamsStrategy: NotificationStrategy<TeamsConfig> = {
  id: TEAMS_STRATEGY_ID,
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
    // `openid` is what makes Microsoft answer with an ID token at all.
    scopes: ["openid", "profile"],
    endpoints: ({ config }) => {
      // "common" works for multi-tenant Microsoft Entra ID apps
      const tenantId = config.tenantId ?? "common";
      return {
        authorizationUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`,
        tokenUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      };
    },
    parseTokenResponse: ({ response }) => {
      const claims = idTokenClaimsSchema.safeParse(
        readTokenClaims({ token: response.id_token }),
      );
      if (!claims.success) {
        throw new Error("Microsoft did not say who signed in (no object ID in the answer)");
      }
      return {
        externalId: claims.data.oid,
        ...(typeof claims.data.name === "string" ? { displayName: claims.data.name } : {}),
      };
    },
  } satisfies StrategyOAuthConfig<TeamsConfig>,

  async send(
    context: NotificationSendContext<TeamsConfig>,
  ): Promise<NotificationDeliveryResult> {
    return postCard({
      context,
      card: buildAdaptiveCard({ notification: context.notification }),
      summary: context.notification.title,
    });
  },

  async sendDigest(
    context: NotificationDigestSendContext<TeamsConfig>,
  ): Promise<NotificationDeliveryResult> {
    return postCard({
      context,
      card: buildDigestCard({ digest: context.digest }),
      summary: toRichDigest({ digest: context.digest }).title,
    });
  },
};

/** Post one Adaptive Card to the linked person. Shared by `send` and `sendDigest`. */
async function postCard({
  context: { contact, strategyConfig, logger },
  card,
  summary,
}: {
  context: Pick<NotificationSendContext<TeamsConfig>, "contact" | "strategyConfig" | "logger">;
  card: object;
  summary: string;
}): Promise<NotificationDeliveryResult> {
  const { tenantId, clientId, clientSecret } = strategyConfig;
  if (!tenantId || !clientId || !clientSecret) {
    return { ok: false, failure: "permanent", error: "Microsoft Teams is not configured" };
  }
  if (!contact) {
    return {
      ok: false,
      failure: "permanent",
      error: "User has not connected their Microsoft account",
    };
  }
  return sendCardToUser({
    credentials: { tenantId, clientId, clientSecret },
    userObjectId: contact,
    card,
    summary: truncateText({ text: summary, max: TEAMS_LIMITS.title }),
    logger,
  });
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


export { buildDigestCard } from "./digest";
