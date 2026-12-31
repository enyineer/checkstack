import type { ConnectionTestOutcome, RegistryDefinition, Text, Logger, Versioned } from "@checkstack/common";
import type {
  ChannelFilter,
  Importance,
  NotificationStage,
  NotificationSubject,
} from "@checkstack/notification-common";

import type { NotificationPersonalChannel } from "./identity";
import type { NotificationMessageFormat } from "./message-format";

/**
 * How serious a notification is. The scale is the platform's own (a severity
 * ladder every channel maps to a color, an emoji or a priority); a channel
 * maps all three levels.
 */
export type NotificationImportance = Importance;

/** A value or a promise of it. */
type MaybePromise<T> = T | Promise<T>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Contact Resolution Types
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** What the platform has stored for one person on one channel. */
export interface NotificationContactPreference {
  /** The external user id of the linked account (OAuth link), or `null`. */
  externalId: string | null;
  /** The person's stored per-channel settings (already decrypted), or `null`. */
  userConfig: Record<string, unknown> | null;
}

/** The person a contact is resolved for. */
export interface NotificationContactUser {
  userId: string;
  email?: string | null;
  displayName?: string | null;
}

/**
 * How a strategy finds the address (`contact`) it delivers to for one person.
 * The platform owns the SETUP flows behind the first four variants (the
 * account email, a settings form, an OAuth link, a proven personal address);
 * `custom` is the open variant: the channel supplies the resolution itself, so
 * a channel with an unusual way of finding people never needs a platform change.
 *
 * Requirements are part of the type: `oauth-link` needs `oauth` and
 * `identity` needs `personal` (see {@link NotificationContactBinding}).
 */
export type NotificationContactResolution =
  | {
      /** The person's account email (`user.email`). */
      type: "auth-email";
    }
  | {
      /** The person provides it in the channel's settings form (a phone number). */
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
  | {
      /** The person links their account by OAuth; the external user id is the contact. */
      type: "oauth-link";
    }
  | {
      /** A proven personal address the platform stores per person (see `personal`). */
      type: "identity";
    }
  | {
      /**
       * The channel resolves the contact itself. Return `undefined` when this
       * person cannot be reached; the platform then skips the channel for them.
       * Pair it with `userConfig` when the person has to provide something.
       */
      type: "custom";
      resolve(args: {
        user: NotificationContactUser;
        preference: NotificationContactPreference | undefined;
      }): MaybePromise<string | undefined>;
    };

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Payload and Result Types
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** One structured fact of a notification (see {@link NotificationPayload.fields}). */
export interface NotificationField {
  name: string;
  value: string;
  /** Hint that the field may share a row with its neighbors. */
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
  importance: NotificationImportance;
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
   * Records this message is about, for a channel that looks things up (a phone
   * call). Unlike `subjects` they are never shown.
   */
  references?: Array<{ kind: string; id: string }>;
  /**
   * The IANA time zone the message's subject lives in (an on-call schedule's),
   * for a recipient who saved none.
   */
  timeZone?: string;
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
  /**
   * How urgently the message must reach the person. `normal` (default) follows
   * the recipient's delivery schedule (quiet hours, digests). `page` means the
   * person must be reached NOW: the platform never holds it for quiet hours or
   * a digest and ignores the recipient's critical-bypass setting. Set by the
   * platform for pages (`notifyUsers`); strategies may use it to choose a more
   * intrusive route (a phone call).
   */
  urgency?: "normal" | "page";
  /**
   * The message is about an on-call alert but calls nobody by itself ("Nobody
   * answered an on-call alert"). It reaches channels that only take on-call
   * alerts, and still waits for quiet hours unlike a `page`.
   */
  onCall?: boolean;
  /**
   * Where the message stands in the life of what it is about: `over` for a
   * recovery, a resolved incident or a finished maintenance. Absent when the
   * sender did not say.
   */
  stage?: NotificationStage;
  /**
   * Opaque id of the call flow a voice channel should play for this message
   * (the voice platform owns the flows). Other channels ignore it.
   */
  callFlowId?: string;
  /**
   * The team responsible for what the message is about. A voice channel uses
   * that team's default call flow; other channels ignore it.
   */
  teamId?: string;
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

/**
 * The thread events the platform sends today. The set is OPEN: the platform may
 * add one (a channel that does not know it treats it as `update`), so never
 * write an exhaustive `switch` without a `default`.
 */
export type NotificationThreadEvent =
  "start" | "update" | "resolve" | (string & {});

/** Where a message sits in its thread. */
export interface NotificationThreadContext {
  /**
   * `start`: no root exists yet, this message becomes the root.
   * `update`: a follow-up of `root`.
   * `resolve`: the closing follow-up of `root`; strategies that can edit or
   * mark the root (Discord edit, Telegram edit) do so.
   */
  event: NotificationThreadEvent;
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
 * How the platform treats a FAILED delivery:
 *
 * - `retryable`: a transient problem (timeout, 5xx, rate limit); the send may
 *   be tried again later. The default for a failure that names no kind.
 * - `permanent`: retrying cannot help (invalid credentials, a rejected
 *   payload); the platform records the failure and does not retry.
 * - `recipient-gone`: the recipient no longer exists on the channel (a deleted
 *   Slack user, a blocked Telegram bot). The platform records it distinctly so
 *   the channel can be turned off for that person.
 */
export type NotificationFailureKind =
  "retryable" | "permanent" | "recipient-gone";

/**
 * Result of sending a notification.
 */
export interface NotificationDeliveryResult {
  /** Whether the notification was sent successfully */
  ok: boolean;
  /**
   * With `ok: true`: the message was accepted but may still not arrive (a phone
   * call that is only queued). Nothing is recorded as delivered; the channel
   * reports the outcome through the delivery report service.
   */
  pending?: true;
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
  /** How the platform treats the failure; see {@link NotificationFailureKind}. */
  failure?: NotificationFailureKind;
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
  TLayoutConfig = undefined,
> {
  /** Full user identity from auth system */
  user: {
    userId: string;
    email?: string;
    displayName?: string;
  };
  /** Resolved contact for this channel (email, phone, slack user ID, etc.) */
  contact: string;
  /**
   * The in-app notification this delivery belongs to, when there is one. A
   * strategy that must make its delivery idempotent (a phone call) keys on it.
   */
  notificationId?: string;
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

/**
 * Why a digest is being delivered. OPEN: the platform may add a reason (a
 * weekly digest), so render an unknown one with a generic heading and never
 * write an exhaustive `switch` without a `default`.
 */
export type NotificationDigestReason =
  "quiet-hours-ended" | "hourly" | "daily" | (string & {});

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
  importance: NotificationImportance;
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
  TLayoutConfig = undefined,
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

/** The OAuth client credentials of a channel. */
export interface StrategyOAuthClient {
  clientId: string;
  clientSecret: string;
}

/** The provider endpoints of a channel (tenant-specific URLs derive from the config). */
export interface StrategyOAuthEndpoints {
  /** Where people are redirected to consent. */
  authorizationUrl: string;
  /** Where the platform exchanges the code for tokens. */
  tokenUrl: string;
}

/**
 * The account a token response links: who the person is on the outside system
 * and the tokens the channel keeps for them. Token fields default to the
 * standard names of the response (`access_token`, `refresh_token`,
 * `expires_in`) when left out.
 */
export interface StrategyOAuthLinkedAccount {
  /** The person's id on the outside system. The channel's `contact`. */
  externalId: string;
  /** Shown as "Connected as ...", when the response carries a name. */
  displayName?: string;
  accessToken?: string;
  refreshToken?: string;
  /** Token lifetime, seconds from now. */
  expiresInSeconds?: number;
}

/**
 * OAuth 2.0 configuration of a channel whose people link their account
 * (`contactResolution: { type: "oauth-link" }`).
 *
 * The platform runs the whole flow (signed, expiring state; redirect URI;
 * code exchange; storing the tokens) at
 * `/api/notification/oauth/<qualifiedId>/{auth,callback}`. The channel only
 * describes its provider. Every function takes ONE typed object and may be
 * async (read a secret, fetch a tenant document).
 */
export interface StrategyOAuthConfig<TConfig = unknown> {
  /** OAuth client credentials, from the admin config. */
  client(args: { config: TConfig }): MaybePromise<StrategyOAuthClient>;
  /** Provider endpoints, from the admin config (tenant-specific URLs). */
  endpoints(args: { config: TConfig }): MaybePromise<StrategyOAuthEndpoints>;
  /** Scopes to request from the provider. */
  scopes: readonly string[];
  /**
   * Turn the token endpoint response into the linked account. Throw when the
   * response does not identify a person (the link then fails with the error).
   *
   * @example ({ response }) => ({ externalId: (response.authed_user as { id: string }).id }) // Slack
   */
  parseTokenResponse(args: {
    response: Record<string, unknown>;
  }): StrategyOAuthLinkedAccount;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Team destinations (a shared room or group a team's alerts go to)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** One pickable destination returned by {@link NotificationTeamDestination.list}. */
export interface NotificationTeamDestinationOption<TTeamAddress> {
  /**
   * The address fields the option fills. A pick replaces the whole address, a
   * stored secret (a webhook URL) included, and the manager may complete it. NEVER put a credential in
   * an option: it is shown to every team manager.
   */
  address: Partial<TTeamAddress>;
  /** What the picker shows, e.g. "#payments-alerts" or "group:default/payments". */
  label: Text;
  description?: Text;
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
   * ("#payments-alerts", "ops@acme.com", "hooks.slack.com/..."). It is DATA
   * (an address rendered for reading), not a translatable label. Never return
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
  instructions?: NotificationInstructions;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Capabilities
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Markdown guidance a channel shows its admins and people. A plain `Text`, or a
 * function of the platform's public base URL for guidance that quotes a
 * callback or webhook URL of this installation.
 */
export type NotificationInstructions =
  Text | ((args: { publicBaseUrl: string | undefined }) => Text);

/**
 * What a channel can do, DECLARED by the channel (never inferred from which
 * optional members it happens to implement). `defineNotificationStrategy`
 * checks every flag that names a member against that member, in both
 * directions, so a declaration cannot drift from the implementation.
 *
 * Every flag defaults to `false`.
 */
export type NotificationChannelCapabilities = {
  /** Implements `sendDigest` (one native message for held notifications). */
  digest?: boolean;
  /** Implements `interactions` (an Acknowledge button that calls back). */
  interactions?: boolean;
  /** Implements `testConnection` (a no-send configuration check). */
  connectionTest?: boolean;
  /** Declares `team` (a shared destination for a team's alerts). */
  team?: boolean;
  /** Declares `personal` (a proven personal address). */
  personal?: boolean;
  /** Declares `oauth` (people link their account by OAuth). */
  oauth?: boolean;
  /** Posts a follow-up into an existing thread (`notification.thread.root`). */
  threads?: boolean;
  /** Renders `imageUrl` inline (otherwise it is shown as a link). */
  images?: boolean;
  /** Takes a more intrusive route for `urgency: "page"` (a phone call). */
  urgentPage?: boolean;
  /** Links back to this installation, so it needs a public base URL. */
  requiresPublicBaseUrl?: boolean;
  /** The channel's documented limit for one message body, in characters. */
  maxBodyLength?: number;
};

/** {@link NotificationChannelCapabilities} with every flag resolved (the erased form carries this). */
export type ResolvedNotificationChannelCapabilities = {
  digest: boolean;
  interactions: boolean;
  connectionTest: boolean;
  team: boolean;
  personal: boolean;
  oauth: boolean;
  threads: boolean;
  images: boolean;
  urgentPage: boolean;
  requiresPublicBaseUrl: boolean;
  maxBodyLength?: number;
};

/**
 * Who may USE a channel. By default the platform synthesizes the access rule
 * `<pluginId>.strategy.<id>.manage` and a person may use the channel only when
 * a role grants it.
 */
export interface NotificationChannelAccess {
  /** What holding the synthesized rule allows. Default: "Use <label> notification channel". */
  description?: Text;
  /**
   * `true`: no rule is synthesized and every signed-in person may use the
   * channel (a channel that needs no per-role gating). Default `false`.
   */
  unrestricted?: boolean;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Notification Strategy Interface
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Everything a notification strategy declares except how it finds a person's
 * contact (see {@link NotificationContactBinding}).
 */
export interface NotificationStrategyBase<
  TConfig = unknown,
  TUserConfig = undefined,
  TLayoutConfig = undefined,
  TTeamAddress = undefined,
> extends RegistryDefinition<TConfig, NotificationChannelCapabilities> {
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
   * The text format this channel renders messages in. The platform's body is
   * markdown; the format says how this channel shows it (and how it writes
   * links and emphasis), so the channel never names another plugin's format.
   * Pick one of the built-ins (`markdownMessageFormat`,
   * `plainTextMessageFormat`, `htmlMessageFormat`) or supply your own
   * {@link NotificationMessageFormat}.
   */
  messageFormat: NotificationMessageFormat;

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
   * What this channel receives while a person has not chosen for themselves
   * (Settings > Personal > Notification settings). Omit it for everything.
   * Declare it for a channel that interrupts, such as a phone call:
   * `{ send: "on-call", minImportance: "info", includeRecoveries: false }`.
   * On-call alerts (`urgency: "page"`) are delivered whatever it says.
   */
  defaultFilter?: ChannelFilter;

  /**
   * Layout configuration for admin customization (optional).
   *
   * Only applicable for strategies that support rich layouts (e.g., email).
   * If defined, admins can customize branding (logo, colors, footer) via
   * the settings UI and the layout is passed to send() as `layoutConfig`.
   */
  layoutConfig?: Versioned<TLayoutConfig>;

  /** Who may use the channel; see {@link NotificationChannelAccess}. */
  access?: NotificationChannelAccess;

  /**
   * Send a notification via this channel.
   *
   * @param context - Send context with user, contact, notification, and config
   * @returns Result indicating success/failure
   */
  send(
    context: NotificationSendContext<TConfig, TUserConfig, TLayoutConfig>,
  ): Promise<NotificationDeliveryResult>;

  /**
   * Return false for an alert type this channel must never carry: nothing is
   * sent, held for a digest or recorded for it, and the person's other channels
   * deliver as usual. The phone channel declines "phone calls are not working"
   * this way. Absent: every notification is accepted.
   */
  acceptsAlertType?(args: { alertType: string }): boolean;

  /**
   * Deliver several held notifications as ONE native digest message (a Discord
   * embed list, Slack blocks, a Telegram list, an email section, a Teams card).
   * Declare `capabilities.digest`. Without it the platform folds the items into
   * a single plain notification and calls `send()`.
   */
  sendDigest?(
    context: NotificationDigestSendContext<TConfig, TUserConfig, TLayoutConfig>,
  ): Promise<NotificationDeliveryResult>;

  /**
   * Inbound button support (an "Acknowledge" button that calls back into
   * Checkstack). Declare `capabilities.interactions`; see
   * {@link NotificationInteractionHandler}. The platform serves it at
   * `/api/notification/interactions/<qualifiedId>`.
   */
  interactions?: NotificationInteractionHandler<TConfig>;

  /**
   * Whether the saved settings are enough to deliver. Only for a channel whose
   * settings are optional in the form although it cannot send without them (a
   * mail server); a required field needs no word here. While it answers false
   * the channel is shown as "Not set up".
   */
  isConfigured?(args: { config: TConfig }): boolean;

  /**
   * A no-send check of the admin config (credentials accepted, host
   * reachable). Declare `capabilities.connectionTest`. Report a COMPLETED check
   * that failed as `{ ok: false }`; the platform turns a thrown error into a
   * failed result too. Never send a message to a person from here.
   */
  testConnection?(args: {
    config: TConfig;
    logger: Logger;
    signal?: AbortSignal;
  }): Promise<ConnectionTestOutcome>;

  /**
   * Called when the admin changes this channel's config, after it is saved.
   * Drop what you cached from the old one (an SMTP transport, a bot client).
   */
  onConfigChanged?(args: {
    config: TConfig;
    logger: Logger;
  }): void | Promise<void>;

  /**
   * Called when the channel is removed (its plugin is uninstalled). Close what
   * you hold open (pools, sockets, timers).
   */
  dispose?(): void | Promise<void>;

  /**
   * Team destinations (optional): lets team managers send the alerts their
   * team can read to a shared room or group. Declare `capabilities.team`. See
   * {@link NotificationTeamDestination}.
   */
  team?: NotificationTeamDestination<TConfig, TUserConfig, TTeamAddress>;

  /**
   * Markdown instructions shown when admins configure platform-wide strategy
   * settings, before the configuration form (how to create API keys, register
   * apps). A function receives the installation's public base URL.
   */
  adminInstructions?: NotificationInstructions;

  /**
   * Markdown instructions shown when people configure their personal settings
   * (connecting or configuring the channel).
   */
  userInstructions?: NotificationInstructions;
}

/**
 * What a channel must provide for the way it finds a person's contact. The
 * requirement is in the type: `identity` needs `personal`, `oauth-link` needs
 * `oauth`; no other way to find a contact accepts either.
 */
export type NotificationContactBinding<TConfig, TPersonalAddress> =
  | {
      contactResolution: { type: "identity" };
      /**
       * A typed personal address, found and proven by the platform (sign-in,
       * directory suggestion confirmed with a code, or manual entry confirmed
       * with a code). The platform passes `personal.contact({ address })` to
       * `send` as `contact`.
       */
      personal: NotificationPersonalChannel<TConfig, TPersonalAddress>;
      oauth?: undefined;
    }
  | {
      contactResolution: { type: "oauth-link" };
      /** How people link their account; see {@link StrategyOAuthConfig}. */
      oauth: StrategyOAuthConfig<TConfig>;
      personal?: undefined;
    }
  | {
      contactResolution: Exclude<
        NotificationContactResolution,
        { type: "identity" } | { type: "oauth-link" }
      >;
      personal?: undefined;
      oauth?: undefined;
    };

/**
 * Represents a notification delivery strategy (e.g., SMTP, Slack, Discord).
 *
 * Strategies are registered via the `notificationStrategyExtensionPoint` and
 * are namespaced by their owning plugin's ID to prevent conflicts.
 *
 * @example
 * ```typescript
 * const configSchema = z.object({ relayUrl: z.url().max(2048).describe("Relay URL") });
 *
 * const relayStrategy: NotificationStrategy<z.infer<typeof configSchema>> = {
 *   id: "relay",
 *   label: "Email relay",
 *   icon: "Mail",
 *   config: new Versioned({ version: 1, schema: configSchema }),
 *   messageFormat: htmlMessageFormat,
 *   contactResolution: { type: "auth-email" },
 *   async send({ contact, notification, strategyConfig }) {
 *     const response = await fetch(strategyConfig.relayUrl, {
 *       method: "POST",
 *       body: JSON.stringify({ to: contact, subject: notification.title }),
 *     });
 *     return { ok: response.ok };
 *   },
 * };
 * ```
 */
export type NotificationStrategy<
  TConfig = unknown,
  TUserConfig = undefined,
  TLayoutConfig = undefined,
  TTeamAddress = undefined,
  TPersonalAddress = unknown,
> = NotificationStrategyBase<
  TConfig,
  TUserConfig,
  TLayoutConfig,
  TTeamAddress
> &
  NotificationContactBinding<TConfig, TPersonalAddress>;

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

/**
 * The erased form of a strategy that the registry stores, built ONLY by
 * `defineNotificationStrategy`: every function takes unknown configs and parses
 * them through the strategy's schemas before calling the typed definition.
 */
export interface ErasedNotificationStrategy extends NotificationStrategyBase<
  unknown,
  unknown,
  unknown,
  unknown
> {
  contactResolution: NotificationContactResolution;
  personal?: NotificationPersonalChannel<unknown, unknown>;
  oauth?: StrategyOAuthConfig<unknown>;
  /** Every flag resolved: the platform reads these, never the presence of a member. */
  capabilities: ResolvedNotificationChannelCapabilities;
}

/**
 * Registered strategy with full namespace information.
 */
export interface RegisteredNotificationStrategy extends ErasedNotificationStrategy {
  /** Fully qualified ID: `{pluginId}.{id}` */
  qualifiedId: string;
  /** Plugin that registered this strategy */
  ownerPluginId: string;
  /**
   * Fully qualified access rule id for this strategy
   * (`{ownerPluginId}.strategy.{id}.manage`), or `undefined` for an
   * `access.unrestricted` channel. Matches the id of the rule synced to the
   * database via `coreHooks.accessRulesRegistered`.
   */
  accessRuleId: string | undefined;
}

/** The registry handle ONE plugin contributes through (bound to that plugin). */
export interface NotificationStrategyContributor {
  /** Register a strategy erased by `defineNotificationStrategy`. */
  register(args: { strategy: ErasedNotificationStrategy }): void;
}

/**
 * Registry for notification strategies.
 * Maintained by notification-backend.
 */
export interface NotificationStrategyRegistry {
  /**
   * The handle one plugin registers through. The strategy is namespaced by,
   * and removed with, that plugin; there is no way to register on behalf of
   * another one.
   */
  forPlugin(args: {
    plugin: { pluginId: string };
  }): NotificationStrategyContributor;

  /**
   * Get a strategy by its qualified ID.
   */
  getStrategy(args: {
    qualifiedId: string;
  }): RegisteredNotificationStrategy | undefined;

  /**
   * Get all registered strategies.
   */
  getStrategies(): RegisteredNotificationStrategy[];

  /**
   * Get all strategies that a user has access to use.
   */
  getStrategiesForUser(args: {
    accessRules: ReadonlySet<string>;
  }): RegisteredNotificationStrategy[];
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// User Preference Types (for typings, actual storage in notification-backend)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
