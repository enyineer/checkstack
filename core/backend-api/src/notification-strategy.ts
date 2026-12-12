import type { Versioned, VersionedRecord } from "./config-versioning";
import type { Logger } from "./types";
import type { NotificationPersonalChannel } from "./notification-identity";
import type {
  PluginMetadata,
  RegistryDefinition,
} from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Contact Resolution Types
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Defines how a notification strategy resolves user contact information.
 */
export type NotificationContactResolution =
  | { type: "auth-email" } // Uses user.email from auth system
  | { type: "auth-provider"; provider: string } // Uses email from specific OAuth provider
  | {
      /** User provides it via the settings form (e.g. a phone number). */
      type: "user-config";
      field: string;
      /**
       * The strategy can still reach a user who never filled `field`, from
       * their account email (it derives its own address from `user.email`).
       * The contact then resolves to the email instead of the user being
       * skipped. Leave unset when the field is the only way to reach them.
       */
      fallbackToEmail?: boolean;
    }
  | { type: "oauth-link" } // Requires OAuth flow (Slack, Discord)
  | {
      /**
       * A proven personal address the platform stores per person (see
       * {@link NotificationStrategy.personal}, which is then required).
       */
      type: "identity";
    };

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Payload and Result Types
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * An entity affected by a notification, surfaced to the recipient as a
 * chip/link/native element. Mirrors `NotificationSubject` from
 * `@checkstack/notification-common` — duplicated here to avoid a runtime
 * dependency from backend-api on notification-common.
 *
 * `kind` is namespaced as `<pluginId>.<localKind>` (e.g., `catalog.system`).
 */
export interface NotificationSubject {
  kind: string;
  id: string;
  name: string;
  url?: string;
  status?: "healthy" | "unhealthy" | "degraded" | "unknown";
}

/** One structured fact of a notification (see {@link NotificationPayload.fields}). */
export interface NotificationField {
  name: string;
  value: string;
  /** Hint that the field may share a row with its neighbours. */
  inline?: boolean;
}

/**
 * The notification content to send via external channel.
 */
export interface NotificationPayload {
  /** Notification title/subject */
  title: string;
  /**
   * Markdown-formatted body content.
   * Strategies that support rich rendering will parse this.
   * Strategies that don't (e.g., SMS) will convert to plain text.
   */
  body?: string;
  /** Importance level for visual differentiation */
  importance: "info" | "warning" | "critical";
  /**
   * Optional call-to-action with custom label.
   * Strategies will render this appropriately (button for email, link for text).
   */
  action?: {
    label: string;
    url: string;
  };
  /**
   * Affected entities. Each strategy renders these in its native format
   * (Slack section, Discord embed field, SMTP card, etc.). For text-only
   * channels, render as a bulleted list with optional URLs.
   *
   * When `action` is null and `subjects` are present, the subject URLs are
   * the recipient's only navigation paths.
   */
  subjects?: NotificationSubject[];
  /**
   * Structured facts shown next to the body as native key/value fields
   * (Discord embed fields, Slack section fields, Teams FactSet, email table),
   * e.g. `Status: Investigating`, `Duration: 12 min`. Strategies without a
   * field concept render them as `Name: value` lines.
   */
  fields?: NotificationField[];
  /** Human-readable origin of the notification, e.g. "Incidents". Shown as a footer / context line. */
  source?: string;
  /** When the event happened (ISO 8601). Defaults to the dispatch time. */
  timestamp?: string;
  /** Optional image or chart URL (http/https). Rendered inline where the channel supports images, otherwise as a link. */
  imageUrl?: string;
  /**
   * Source type identifier for filtering and templates.
   * Examples: "password-reset", "healthcheck.alert", "maintenance.reminder"
   */
  type: string;
  /**
   * The alert type this notification belongs to (e.g.
   * `healthcheck.system-health`), when it came from a follow. Channels with a
   * topic concept (Backstage) group by it. Absent for transactional and test
   * messages.
   */
  alertType?: string;
  /**
   * Threading context, set by the platform for notifications that belong to a
   * thread (an incident's timeline). Strategies that can reply in a thread
   * (Slack `thread_ts`, Telegram `reply_to_message_id`, email `In-Reply-To`)
   * post this message as a follow-up of {@link NotificationThreadContext.root}
   * and report the root they established through
   * {@link NotificationDeliveryResult.threadRoot}. Strategies without a thread
   * concept ignore it and send a normal message.
   */
  thread?: NotificationThreadContext;
  /**
   * Interactive controls to render on the message. Only set when the strategy
   * declares {@link NotificationStrategy.interactions} and the platform can
   * map clicks back to Checkstack users. Strategies without interactivity
   * ignore it.
   */
  interactive?: NotificationInteractive;
}

/**
 * A message the strategy previously sent on this channel to this recipient,
 * identified by whatever the channel needs to address it again.
 */
export interface NotificationThreadRef {
  /** Channel-native message id (Slack `ts`, Telegram `message_id`, email `Message-ID`). */
  externalId: string;
  /**
   * Extra coordinates the channel needs to address the message (Slack
   * `channel`, Discord `channelId` / `guildId`). String values only; stored as
   * is and handed back on the next send.
   */
  meta?: Record<string, string>;
}

/** Where a message sits in its thread. */
export interface NotificationThreadContext {
  /**
   * `start`: no root exists yet, this message becomes the root.
   * `update`: a follow-up of `root`.
   * `resolve`: the closing follow-up of `root`; strategies that can edit or
   * mark the root (Discord edit, Telegram edit) do so.
   */
  event: "start" | "update" | "resolve";
  /**
   * The thread key (the collapse key, e.g. `healthcheck.system-health.<id>`),
   * the same for every message of the thread. Channels that update one entry
   * in place (Backstage `scope`) use it as that entry's key.
   */
  key?: string;
  /** The thread root previously stored for this (thread, channel, recipient). */
  root?: NotificationThreadRef;
}

/** Interactive controls rendered by strategies that support them. */
export interface NotificationInteractive {
  /**
   * An "Acknowledge" button. `actionId` is the opaque, server-stored handle the
   * button carries back (a UUID, 36 chars, safe for Telegram's 64-byte
   * `callback_data`). It is NOT a credential: the clicker is identified by the
   * channel's verified signature and authorized as that Checkstack user.
   */
  acknowledge?: { actionId: string; label?: string };
}

/**
 * Result of sending a notification.
 */
export interface NotificationDeliveryResult {
  /** Whether the notification was sent successfully */
  success: boolean;
  /** Strategy-specific external message ID for tracking */
  externalId?: string;
  /**
   * The thread root this send established (or re-established after the stored
   * root turned out to be gone). The platform stores it per (thread, channel,
   * recipient) and passes it back as `notification.thread.root` on the next
   * message of the same thread. Leave undefined when the message was a reply to
   * an existing root, or when the channel has no thread concept.
   */
  threadRoot?: NotificationThreadRef;
  /** Error message if send failed */
  error?: string;
  /** For rate limiting or retry logic (milliseconds) */
  retryAfterMs?: number;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Send Context
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Context passed to the strategy's send() method.
 */
export interface NotificationSendContext<
  TConfig,
  TUserConfig = undefined,
  TLayoutConfig = undefined
> {
  /** Full user identity from auth system */
  user: {
    userId: string;
    email?: string;
    displayName?: string;
  };
  /** Resolved contact for this channel (email, phone, slack user ID, etc.) */
  contact: string;
  /** The notification content to send */
  notification: NotificationPayload;
  /** Admin-configured strategy settings (global) */
  strategyConfig: TConfig;
  /** User-specific settings (if userConfig schema is defined) */
  userConfig: TUserConfig | undefined;
  /** Admin-configured layout settings (if strategy defines layoutConfig) */
  layoutConfig: TLayoutConfig | undefined;
  /** Logger for strategy to log errors and diagnostics */
  logger: Logger;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Digests
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Why a digest is being delivered. */
export type NotificationDigestReason =
  | "quiet-hours-ended"
  | "hourly"
  | "daily";

/**
 * Notifications held for a recipient and delivered together as ONE message.
 * `items` are the held notifications (capped by the platform); `totalCount` is
 * the true number held, so renderers can say "and 14 more".
 */
export interface NotificationDigest {
  reason: NotificationDigestReason;
  /** Held notifications, oldest first, at most the platform cap. */
  items: NotificationPayload[];
  /** How many notifications were held in total (>= items.length). */
  totalCount: number;
  /** Highest importance among ALL held notifications. */
  importance: "info" | "warning" | "critical";
  /** When the oldest held notification was created (ISO 8601). */
  windowStart: string;
  /** When the digest was assembled (ISO 8601). */
  windowEnd: string;
  /** Absolute link to the in-app inbox, when the platform base URL is known. */
  inboxUrl?: string;
}

/** Context passed to a strategy's optional `sendDigest()`. */
export interface NotificationDigestSendContext<
  TConfig,
  TUserConfig = undefined,
  TLayoutConfig = undefined
> {
  user: NotificationSendContext<TConfig, TUserConfig, TLayoutConfig>["user"];
  contact: string;
  digest: NotificationDigest;
  strategyConfig: TConfig;
  userConfig: TUserConfig | undefined;
  layoutConfig: TLayoutConfig | undefined;
  logger: Logger;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Interactions (buttons that call back into Checkstack)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** A raw inbound HTTP request from a chat platform. The body is the EXACT bytes received (signatures cover them). */
export interface NotificationInteractionRequest {
  method: string;
  url: string;
  headers: Headers;
  rawBody: string;
}

/** A response the platform returns to the chat platform. */
export interface NotificationInteractionHttpResponse {
  status: number;
  headers?: Record<string, string>;
  body: string;
  /**
   * After answering, POST this JSON body to `url` (Slack's `response_url`,
   * which is how a `block_actions` request is answered). The platform sends it
   * through its SSRF-guarded egress, only for `https` URLs.
   */
  followUp?: { url: string; body: unknown };
}

/** The person who clicked, as the chat platform identified them. */
export interface NotificationInteractionActor {
  /** Stable platform user id (Slack `U123`, Discord user id, Telegram user id). */
  externalUserId: string;
  displayName?: string;
}

/** What happened when the platform tried to apply the clicked action. */
export type NotificationInteractionOutcome =
  | { status: "done"; message: string }
  | { status: "already-done"; message: string }
  | { status: "unlinked"; message: string; linkUrl: string }
  | { status: "forbidden"; message: string }
  | { status: "expired"; message: string }
  | { status: "failed"; message: string };

/**
 * Result of verifying and parsing an inbound interaction request. Verification
 * (signature, timestamp freshness) happens inside the strategy, which owns the
 * platform's scheme; an unverified request is always a `respond` with 401.
 */
export type NotificationInteractionParseResult =
  | {
      /** A reply that needs no Checkstack action: handshake, ping, rejection. */
      kind: "respond";
      response: NotificationInteractionHttpResponse;
    }
  | {
      kind: "acknowledge";
      /** The `actionId` the clicked button carried. */
      actionId: string;
      actor: NotificationInteractionActor;
      /**
       * Unique key of this signed delivery (Slack timestamp+signature, Discord
       * interaction id, Telegram update id). The platform stores it and rejects
       * a second request with the same key (replay protection).
       */
      replayKey: string;
      /** Render the platform-native reply for the outcome (an ephemeral message). */
      reply: (
        outcome: NotificationInteractionOutcome,
      ) => NotificationInteractionHttpResponse;
    };

/** Inbound-interaction support of a strategy (buttons that call Checkstack). */
export interface NotificationInteractionHandler<TConfig = unknown> {
  /**
   * Verify the request's authenticity and parse it. MUST reject (401) anything
   * whose signature does not verify against `strategyConfig`, and anything
   * older than the replay window. MUST NOT throw on malformed input; return a
   * `respond` with 400 instead.
   */
  handle(args: {
    request: NotificationInteractionRequest;
    strategyConfig: TConfig;
    now: Date;
    logger: Logger;
  }): Promise<NotificationInteractionParseResult>;
  /**
   * Whether the channel is set up for buttons (its signing secret / public key
   * is configured). The platform only renders buttons for strategies that
   * report `true`.
   */
  isEnabled(args: { strategyConfig: TConfig }): boolean;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// OAuth Configuration for Strategies
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * OAuth 2.0 configuration for notification strategies.
 *
 * When a strategy provides this configuration, the notification-backend
 * registry automatically registers HTTP endpoints for the OAuth flow:
 * - GET /api/notification/oauth/{qualifiedId}/auth
 * - GET /api/notification/oauth/{qualifiedId}/callback
 * - POST /api/notification/oauth/{qualifiedId}/refresh
 * - DELETE /api/notification/oauth/{qualifiedId}/unlink
 */
export interface StrategyOAuthConfig<TConfig = unknown> {
  /**
   * OAuth 2.0 client ID.
   * Receives the strategy config so credentials can be extracted directly.
   */
  clientId: (config: TConfig) => string;

  /**
   * OAuth 2.0 client secret.
   * Receives the strategy config so credentials can be extracted directly.
   */
  clientSecret: (config: TConfig) => string;

  /**
   * Scopes to request from the OAuth provider.
   */
  scopes: string[];

  /**
   * Provider's authorization URL (where users are redirected to consent).
   * Receives the strategy config for tenant-specific URLs.
   * @example (config) => `https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/authorize`
   */
  authorizationUrl: (config: TConfig) => string;

  /**
   * Provider's token exchange URL.
   * Receives the strategy config for tenant-specific URLs.
   * @example (config) => `https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/token`
   */
  tokenUrl: (config: TConfig) => string;

  /**
   * Extract the user's external ID from the token response.
   * This ID is used to identify the user on the external platform.
   *
   * @example (response) => (response.authed_user as { id: string }).id // Slack
   */
  extractExternalId: (tokenResponse: Record<string, unknown>) => string;

  /**
   * Optional: Extract access token from response.
   * Default: response.access_token
   */
  extractAccessToken?: (response: Record<string, unknown>) => string;

  /**
   * Optional: Extract refresh token from response.
   * Default: response.refresh_token
   */
  extractRefreshToken?: (
    response: Record<string, unknown>
  ) => string | undefined;

  /**
   * Optional: Extract token expiration (seconds from now).
   * Default: response.expires_in
   */
  extractExpiresIn?: (response: Record<string, unknown>) => number | undefined;

  /**
   * Optional: Custom state encoder for CSRF protection.
   * Default implementation encodes userId and returnUrl as base64 JSON.
   */
  encodeState?: (userId: string, returnUrl: string) => string;

  /**
   * Optional: Custom state decoder.
   * Must match the encoder implementation.
   */
  decodeState?: (state: string) => { userId: string; returnUrl: string };

  /**
   * Optional: Custom authorization URL builder.
   * Use when provider has non-standard OAuth parameters.
   */
  buildAuthUrl?: (params: {
    clientId: string;
    redirectUri: string;
    scopes: string[];
    state: string;
  }) => string;

  /**
   * Optional: Custom token refresh logic.
   * Only needed if the provider uses refresh tokens.
   */
  refreshToken?: (refreshToken: string) => Promise<{
    accessToken: string;
    refreshToken?: string;
    expiresIn?: number;
  }>;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Team destinations (a shared room or group a team's alerts go to)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** One pickable destination returned by {@link NotificationTeamDestination.list}. */
export interface NotificationTeamDestinationOption<TTeamAddress> {
  /**
   * The address fields the option fills. The picker merges them into what the
   * manager typed, so a list that only knows the channel (a Slack channel id)
   * leaves the rest (a webhook URL) to the manager. NEVER put a credential in
   * an option: it is shown to every team manager.
   */
  address: Partial<TTeamAddress>;
  /** What the picker shows, e.g. "#payments-alerts" or "group:default/payments". */
  label: string;
  description?: string;
}

/**
 * Team support of a strategy: a shared destination (a Slack channel webhook,
 * a Discord channel webhook, a mailing list, a Telegram group, a Backstage
 * group) that a team manager points the team's alerts at.
 *
 * The platform stores the address per team channel, verifies it with a code
 * sent through {@link NotificationStrategy.send} before anything else is sent,
 * and only delivers alerts the TEAM can read. The strategy itself only says
 * what an address looks like and how `send()` receives it, so the same
 * `send()` serves people and teams.
 */
export interface NotificationTeamDestination<
  TConfig,
  TUserConfig,
  TTeamAddress,
> {
  /** Shape of a team address. Stored per channel, so it is versioned. */
  address: Versioned<TTeamAddress>;
  /**
   * A short, non-secret description of the address for lists and logs
   * ("#payments-alerts", "ops@acme.com", "hooks.slack.com/..."). Never return
   * a credential (a full webhook URL with its token, a signing secret).
   */
  describe(args: { address: TTeamAddress }): string;
  /**
   * How `send()` receives the address: the `contact` string and, for
   * strategies whose `send()` reads `userConfig`, the user-config value to pass.
   */
  toRecipient(args: { address: TTeamAddress }): {
    contact: string;
    userConfig: TUserConfig | undefined;
  };
  /**
   * Optional picker: destinations the channel can find on its own (Slack
   * channels, Backstage groups) matching `query`. Without it the manager types
   * the address.
   */
  list?(args: {
    strategyConfig: TConfig;
    query: string;
    logger: Logger;
  }): Promise<NotificationTeamDestinationOption<TTeamAddress>[]>;
  /**
   * Whether `list` works with the current admin config (e.g. it needs a bot
   * token). Without it, a strategy with `list` always offers the picker.
   */
  canList?(args: { strategyConfig: TConfig }): boolean;
  /** Markdown shown next to the address form (where to find the webhook URL, ...). */
  instructions?: string;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Notification Strategy Interface
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Represents a notification delivery strategy (e.g., SMTP, Slack, Discord).
 *
 * Strategies are registered via the `notificationStrategyExtensionPoint` and
 * are namespaced by their owning plugin's ID to prevent conflicts.
 *
 * @example
 * ```typescript
 * const smtpStrategy: NotificationStrategy<SmtpConfig> = {
 *   id: 'smtp',
 *   label: 'Email (SMTP)',
 *   icon: 'mail',
 *   config: new Versioned({ version: 1, schema: smtpConfigSchema }),
 *   contactResolution: { type: 'auth-email' },
 *   async send({ contact, notification, strategyConfig }) {
 *     await sendEmail({ to: contact, subject: notification.title, ... });
 *     return { success: true };
 *   }
 * };
 * ```
 */
export interface NotificationStrategy<
  TConfig = unknown,
  TUserConfig = undefined,
  TLayoutConfig = undefined,
  TTeamAddress = undefined,
  TPersonalAddress = unknown
> extends RegistryDefinition<TConfig> {
  /**
   * Unique identifier within the owning plugin's namespace.
   * Will be qualified as `{pluginId}.{id}` at runtime.
   * Example: 'smtp' becomes 'notification-smtp.smtp'
   */
  id: string;

  /**
   * Global strategy configuration (admin-managed): `label`, `description`,
   * `icon` and the versioned `config` come from {@link RegistryDefinition}.
   */
  config: Versioned<TConfig>;

  /**
   * Per-user configuration schema (if users need to provide info).
   *
   * Examples:
   * - SMTP: undefined (uses auth email, no user config needed)
   * - SMS: new Versioned({ schema: z.object({ phoneNumber: z.string() }) })
   * - Slack: undefined (uses OAuth linking)
   */
  userConfig?: Versioned<TUserConfig>;

  /**
   * Layout configuration for admin customization (optional).
   *
   * Only applicable for strategies that support rich layouts (e.g., email).
   * If defined, admins can customize branding (logo, colors, footer) via
   * the settings UI and the layout is passed to send() as `layoutConfig`.
   *
   * @example
   * ```typescript
   * layoutConfig: new Versioned({
   *   version: 1,
   *   schema: z.object({
   *     logoUrl: z.string().url().optional(),
   *     primaryColor: z.string().default("#17191C"),
   *     footerText: z.string().default("Sent by Checkstack"),
   *   }),
   * })
   * ```
   */
  layoutConfig?: Versioned<TLayoutConfig>;

  /**
   * How this strategy resolves user contact information.
   */
  contactResolution: NotificationContactResolution;

  /**
   * A typed personal address, found and proven by the platform (sign-in,
   * directory suggestion confirmed with a code, or manual entry confirmed with
   * a code). Required with `contactResolution: { type: "identity" }`. The
   * platform passes `personal.contact({ address })` to `send` as `contact`.
   */
  personal?: NotificationPersonalChannel<TConfig, TPersonalAddress>;

  /**
   * Send a notification via this channel.
   *
   * @param context - Send context with user, contact, notification, and config
   * @returns Result indicating success/failure
   */
  send(
    context: NotificationSendContext<TConfig, TUserConfig, TLayoutConfig>
  ): Promise<NotificationDeliveryResult>;

  /**
   * Deliver several held notifications as ONE native digest message (a Discord
   * embed list, Slack blocks, a Telegram list, an email section, a Teams card).
   * Optional: without it the platform folds the items into a single plain
   * notification and calls `send()`.
   */
  sendDigest?(
    context: NotificationDigestSendContext<TConfig, TUserConfig, TLayoutConfig>
  ): Promise<NotificationDeliveryResult>;

  /**
   * Inbound button support (an "Acknowledge" button that calls back into
   * Checkstack). Optional; see {@link NotificationInteractionHandler}. The
   * platform serves it at `/api/notification/interactions/<qualifiedId>`.
   */
  interactions?: NotificationInteractionHandler<TConfig>;

  /**
   * OAuth configuration for strategies that use OAuth linking.
   *
   * When provided, the notification-backend registry automatically registers
   * HTTP handlers for the OAuth flow. No manual endpoint registration needed.
   *
   * Required when contactResolution is { type: 'oauth-link' }.
   *
   * @example
   * ```typescript
   * oauth: {
   *   clientId: () => configService.get('slack.clientId'),
   *   clientSecret: () => configService.get('slack.clientSecret'),
   *   scopes: ['users:read', 'chat:write'],
   *   authorizationUrl: 'https://slack.com/oauth/v2/authorize',
   *   tokenUrl: 'https://slack.com/api/oauth.v2.access',
   *   extractExternalId: (res) => (res.authed_user as { id: string }).id,
   * }
   * ```
   */
  oauth?: StrategyOAuthConfig<TConfig>;

  /**
   * Team destinations (optional): lets team managers send the alerts their
   * team can read to a shared room or group. See
   * {@link NotificationTeamDestination}.
   */
  team?: NotificationTeamDestination<TConfig, TUserConfig, TTeamAddress>;

  /**
   * Markdown instructions shown when admins configure platform-wide strategy settings.
   * Displayed in the StrategyConfigCard before the configuration form.
   *
   * Use this to provide setup guidance (e.g., how to create API keys, register apps).
   *
   * @example
   * ```typescript
   * adminInstructions: `
   * ## Setup a Telegram Bot
   * 1. Open [@BotFather](https://t.me/BotFather) in Telegram
   * 2. Send \`/newbot\` and follow the prompts
   * 3. Copy the bot token
   * `
   * ```
   */
  adminInstructions?: string;

  /**
   * Markdown instructions shown when users configure their personal settings.
   * Displayed in the UserChannelCard when connecting/configuring.
   *
   * Use this to guide users through linking their account or setting up the channel.
   */
  userInstructions?: string;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Registry Types
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Send context of an ERASED strategy: the configs are not yet validated. The
 * erased `send` (built by `defineNotificationStrategy`) parses each through the
 * strategy's own schema before the typed `send` runs.
 */
export type ErasedNotificationSendContext = NotificationSendContext<
  unknown,
  unknown,
  unknown
>;

/** Digest send context of an ERASED strategy (see {@link ErasedNotificationSendContext}). */
export type ErasedNotificationDigestSendContext = NotificationDigestSendContext<
  unknown,
  unknown,
  unknown
>;

/**
 * The erased form of a strategy that the registry stores, built ONLY by
 * `defineNotificationStrategy`: every function takes unknown configs and parses
 * them through the strategy's schemas before calling the typed definition.
 */
export interface ErasedNotificationStrategy
  extends NotificationStrategy<unknown, unknown, unknown, unknown, unknown> {
  /** The typed definition this was erased from (identity lookups). */
  definition: object;
}

/**
 * Registered strategy with full namespace information.
 */
export interface RegisteredNotificationStrategy
  extends ErasedNotificationStrategy {
  /** Fully qualified ID: `{pluginId}.{id}` */
  qualifiedId: string;
  /** Plugin that registered this strategy */
  ownerPluginId: string;
  /**
   * Fully qualified access rule id for this strategy
   * (`{ownerPluginId}.strategy.{id}.manage`). Matches the id of the rule
   * synced to the database via `coreHooks.accessRulesRegistered`.
   */
  accessRuleId: string;
}

/**
 * Registry for notification strategies.
 * Maintained by notification-backend.
 */
export interface NotificationStrategyRegistry {
  /**
   * Register a notification strategy, erased by `defineNotificationStrategy`.
   * Must be called during plugin initialization.
   *
   * @param strategy - The erased strategy to register
   * @param pluginMetadata - Plugin metadata for namespacing
   */
  register(
    strategy: ErasedNotificationStrategy,
    pluginMetadata: PluginMetadata
  ): void;

  /**
   * Get a strategy by its qualified ID.
   *
   * @param qualifiedId - Full ID in format `{pluginId}.{strategyId}`
   */
  getStrategy(
    qualifiedId: string
  ): RegisteredNotificationStrategy | undefined;

  /**
   * Get all registered strategies.
   */
  getStrategies(): RegisteredNotificationStrategy[];

  /**
   * Get all strategies that a user has access to use.
   *
   * @param userAccessRules - Set of access rule IDs the user has
   */
  getStrategiesForUser(
    userAccessRules: Set<string>
  ): RegisteredNotificationStrategy[];
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// User Preference Types (for typings, actual storage in notification-backend)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * User's notification preference for a specific strategy.
 */
export interface UserNotificationPreference {
  /** User ID */
  userId: string;
  /** Qualified strategy ID */
  strategyId: string;
  /** User's strategy-specific config (validated via strategy.userConfig) */
  config: VersionedRecord<unknown> | null;
  /** Whether user has enabled this channel */
  enabled: boolean;
  /** External user ID from OAuth linking (e.g., Slack user ID) */
  externalId: string | null;
  /** When the external account was linked */
  linkedAt: Date | null;
}
