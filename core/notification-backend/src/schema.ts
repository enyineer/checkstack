import {
  pgTable,
  pgEnum,
  text,
  boolean,
  uuid,
  timestamp,
  jsonb,
  primaryKey,
  index,
  integer,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  ChannelFilter,
  NotificationAction,
  NotificationDetails,
  NotificationSubject,
} from "@checkstack/notification-common";

// User notifications table
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(), // No FK - cross-schema limitation
    title: text("title").notNull(),
    /** Notification body content (supports markdown) */
    body: text("body").notNull(),
    /** Single primary action button */
    action: jsonb("action").$type<NotificationAction | null>(),
    importance: text("importance").notNull().default("info"), // 'info' | 'warning' | 'critical'
    isRead: boolean("is_read").notNull().default(false),
    /**
     * Collapse key shared by related notifications. Notifications with the
     * same (userId, collapseKey) collapse into one card on the frontend.
     * Examples: "incident.incident.<id>", "healthcheck.healthcheck.<id>".
     * Distinct from `notification_groups.id` (which is a subscription target).
     * Kept as `group_id` at the column level for backwards compatibility; the
     * TypeScript field name reflects its true purpose.
     */
    collapseKey: text("group_id"),
    /**
     * Affected entities. Each renders as a chip (in-app) or a link (in
     * notification strategies). When `action` is null, these are the only
     * navigation paths; when present, they supplement the primary CTA.
     */
    subjects: jsonb("subjects").$type<NotificationSubject[] | null>(),
    /**
     * Times the notification tells about, as data. Absent on notifications from
     * before 1.0, whose body holds the finished text.
     */
    details: jsonb("details").$type<NotificationDetails | null>(),
    /**
     * Caller-supplied dedupe key (e.g. `problem:<id>:<seq>`): a retried send
     * with the same key inserts nothing for a user who already has it, and
     * nothing goes out externally a second time.
     */
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    userIdempotencyIdx: uniqueIndex("notifications_user_idempotency_uq")
      .on(t.userId, t.idempotencyKey)
      .where(sql`idempotency_key IS NOT NULL`),
    userCollapseIdx: index("notifications_user_collapse_idx").on(
      t.userId,
      t.collapseKey,
    ),
    userCreatedIdx: index("notifications_user_created_idx").on(
      t.userId,
      t.createdAt,
    ),
    // Backs the retention purge (range scan on created_at across all users).
    createdIdx: index("notifications_created_idx").on(t.createdAt),
  }),
);

// Notification groups (created by plugins)
// ID is namespaced: "pluginId.groupName"
export const notificationGroups = pgTable("notification_groups", {
  id: text("id").primaryKey(), // Namespaced: "pluginId.groupName"
  name: text("name").notNull(),
  description: text("description").notNull(),
  ownerPlugin: text("owner_plugin").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// User-group subscriptions
export const notificationSubscriptions = pgTable(
  "notification_subscriptions",
  {
    userId: text("user_id").notNull(),
    groupId: text("group_id")
      .notNull()
      .references(() => notificationGroups.id, { onDelete: "cascade" }),
    subscribedAt: timestamp("subscribed_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.groupId] }),
  })
);

// Note: User notification preferences are now stored via ConfigService
// using the user-pref.{userId}.{strategyId} pattern for automatic
// secret encryption of OAuth tokens.

/**
 * Notification target type registry. Owned by a plugin (catalog owns
 * `catalog.system` and `catalog.group`). The owner pushes resource
 * lifecycle events to notification-backend; the backend uses this
 * registry to route subscription specs to known resources and to walk
 * parent inheritance during dispatch.
 */
export const notificationTargets = pgTable("notification_targets", {
  targetTypeId: text("target_type_id").primaryKey(),
  ownerPlugin: text("owner_plugin").notNull(),
  resourceKind: text("resource_kind").notNull(),
  parentTargetTypeId: text("parent_target_type_id"),
  /** Page of one resource, `{resourceKey}` filled in (from the target's `linkOf`). */
  linkTemplate: text("link_template"),
  registeredAt: timestamp("registered_at").defaultNow().notNull(),
});

/**
 * Resources of a target type. Pushed by the target owner whenever a
 * resource is created or renamed; removed on deletion. notification-
 * backend keeps a notification group materialized for every
 * (registered spec × resource) pair derived from this table.
 */
export const notificationResources = pgTable(
  "notification_resources",
  {
    targetTypeId: text("target_type_id")
      .notNull()
      .references(() => notificationTargets.targetTypeId, {
        onDelete: "cascade",
      }),
    resourceKey: text("resource_key").notNull(),
    displayLabel: text("display_label").notNull(),
    upsertedAt: timestamp("upserted_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.targetTypeId, t.resourceKey] }),
  }),
);

/**
 * Parent edges between resources. Populated by target owners via
 * `setNotificationResourceParents` (catalog calls it on
 * addSystemToGroup / removeSystemFromGroup / system create). Read at
 * dispatch time to compute inherited group ids.
 */
export const notificationResourceParents = pgTable(
  "notification_resource_parents",
  {
    childTargetTypeId: text("child_target_type_id").notNull(),
    childResourceKey: text("child_resource_key").notNull(),
    parentTargetTypeId: text("parent_target_type_id").notNull(),
    parentResourceKey: text("parent_resource_key").notNull(),
  },
  (t) => ({
    pk: primaryKey({
      columns: [
        t.childTargetTypeId,
        t.childResourceKey,
        t.parentTargetTypeId,
        t.parentResourceKey,
      ],
    }),
    childIdx: index("notification_resource_parents_child_idx").on(
      t.childTargetTypeId,
      t.childResourceKey,
    ),
  }),
);

/**
 * Subscription-spec registry. Every dispatch must reference a specId
 * that exists here, owned by the calling plugin. notification-backend
 * provisions one notification group per (spec × resource) pair where
 * `resource.targetTypeId == spec.targetTypeId`.
 */
export const subscriptionSpecs = pgTable(
  "subscription_specs",
  {
    specId: text("spec_id").primaryKey(),
    ownerPlugin: text("owner_plugin").notNull(),
    localId: text("local_id").notNull(),
    targetTypeId: text("target_type_id")
      .notNull()
      .references(() => notificationTargets.targetTypeId),
    displayTitle: text("display_title").notNull(),
    displayDescription: text("display_description").notNull(),
    displayIconName: text("display_icon_name"),
    registeredAt: timestamp("registered_at").defaultNow().notNull(),
  },
  (t) => ({
    ownerTargetIdx: index("subscription_specs_owner_target_idx").on(
      t.ownerPlugin,
      t.targetTypeId,
    ),
  }),
);

/**
 * What each user follows or mutes. One row per (user, resource); the resource
 * may be any target type, including the implicit root
 * `notification.everything` / `all`. `alert_type_ids` NULL means every alert
 * type, including ones registered later. A follow on a parent covers its
 * children; the decision is `decideFollow` in notification-common.
 */
export const notificationFollows = pgTable(
  "notification_follows",
  {
    userId: text("user_id").notNull(),
    targetTypeId: text("target_type_id").notNull(),
    resourceKey: text("resource_key").notNull(),
    mode: text("mode").$type<"follow" | "mute">().notNull(),
    alertTypeIds: text("alert_type_ids").array(),
    minImportance: text("min_importance")
      .$type<"info" | "warning" | "critical">()
      .notNull()
      .default("info"),
    /** Environments covered; NULL = all (see `FollowSetting.environmentIds`). */
    environmentIds: text("environment_ids").array(),
    /** With `environment_ids`: also cover notifications not tied to an environment. */
    includeUnscoped: boolean("include_unscoped").notNull().default(true),
    /** Name snapshot for resources with no registered name (e.g. incidents). */
    label: text("label"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.targetTypeId, t.resourceKey] }),
    resourceIdx: index("notification_follows_resource_idx").on(
      t.targetTypeId,
      t.resourceKey,
    ),
  }),
);

/**
 * Alert types: the kinds of notification a plugin sends ("Incidents").
 * Registered by the owning plugin at startup.
 */
export const alertTypes = pgTable("notification_alert_types", {
  alertTypeId: text("alert_type_id").primaryKey(),
  ownerPlugin: text("owner_plugin").notNull(),
  localId: text("local_id").notNull(),
  displayTitle: text("display_title").notNull(),
  displayDescription: text("display_description").notNull(),
  displayIconName: text("display_icon_name"),
  aboutTargetTypeIds: text("about_target_type_ids").array().notNull(),
  /** Qualified rules a recipient must also hold (see `AlertTypeRecord.readRuleIds`). */
  readRuleIds: text("read_rule_ids")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  registeredAt: timestamp("registered_at").defaultNow().notNull(),
});

/**
 * One row per old subscription spec whose subscribers were turned into
 * followers of the alert type replacing it, so the conversion runs once
 * (and only on one pod: the insert claims it inside the same transaction).
 */
export const followMigrations = pgTable("notification_follow_migrations", {
  legacySpecId: text("legacy_spec_id").primaryKey(),
  alertTypeId: text("alert_type_id").notNull(),
  migratedFollows: integer("migrated_follows").notNull(),
  migratedAt: timestamp("migrated_at").defaultNow().notNull(),
});

/**
 * Status enum for per-channel delivery attempts. Each attempted send
 * via an external delivery strategy resolves to exactly one of these
 * states. Visibility-only — retries are NOT implemented yet (deferred
 * to v1.1); a failure here is a final, surfaced outcome admins can
 * action manually.
 */
export const notificationDeliveryStatusEnum = pgEnum(
  "notification_delivery_status",
  ["success", "failure"],
);

/**
 * Per-channel delivery attempt log. Written best-effort by the dispatch
 * loop on every `strategy.send(...)` call (success or failure). Surfaces
 * silent external-delivery failures to admins so they can detect a
 * misconfigured webhook / dead channel without grepping logs.
 *
 * - `notificationId` cascades on delete so retention sweeps that drop
 *   notifications also drop their attempt rows.
 * - `errorMessage` MUST flow through `extractErrorMessage` so secrets
 *   embedded in raw error objects (webhook URLs, tokens) are not
 *   persisted verbatim.
 * - `durationMs` captures wall-clock time of the `send()` call only —
 *   not contact resolution or config loading.
 */
export const notificationDeliveryAttempts = pgTable(
  "notification_delivery_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    /** Qualified strategy id, e.g. `notification-discord.send`. */
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    attemptedAt: timestamp("attempted_at").defaultNow().notNull(),
    status: notificationDeliveryStatusEnum("status").notNull(),
    errorMessage: text("error_message"),
    durationMs: integer("duration_ms").notNull(),
  },
  (t) => ({
    notificationIdx: index("notification_delivery_attempts_notification_idx").on(
      t.notificationId,
    ),
    attemptedAtIdx: index("notification_delivery_attempts_attempted_at_idx").on(
      t.attemptedAt,
    ),
    // Server-side filters of the attempts inspector (channel, status) keep the
    // newest-first order, so each is a (filter, attemptedAt) index.
    strategyAttemptedIdx: index(
      "notification_delivery_attempts_strategy_attempted_idx",
    ).on(t.strategyQualifiedId, t.attemptedAt),
    statusAttemptedIdx: index(
      "notification_delivery_attempts_status_attempted_idx",
    ).on(t.status, t.attemptedAt),
  }),
);

/**
 * Outstanding sends outside the app. A row is written together with the
 * notification it sends and deleted once every channel was tried, so a crash or
 * a database error in between loses nothing: another pod finishes the row when
 * its claim runs out (`next_attempt_at`).
 */
export const notificationFanOuts = pgTable(
  "notification_fan_outs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<"user" | "team">().notNull(),
    /** The person's notification; null for the team channels of an alert. */
    notificationId: uuid("notification_id").references(() => notifications.id, {
      onDelete: "cascade",
    }),
    userId: text("user_id"),
    /** The message and how to send it, parsed when a pod picks the row up. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    /** End of the current claim, or when to try again. */
    nextAttemptAt: timestamp("next_attempt_at").notNull(),
    claimToken: text("claim_token"),
    /** Claims so far, the first one included. */
    attempts: integer("attempts").notNull().default(1),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    dueIdx: index("notification_fan_outs_due_idx").on(t.nextAttemptAt),
    notificationIdx: index("notification_fan_outs_notification_idx").on(
      t.notificationId,
    ),
  }),
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Delivery schedule: quiet hours and digests (per user, per channel)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * A user's quiet hours for EXTERNAL channels. During the window non-critical
 * notifications are held and delivered as one digest per channel when it ends.
 * One row per user; absent means "no quiet hours".
 */
export const notificationUserDeliverySettings = pgTable(
  "notification_user_delivery_settings",
  {
    userId: text("user_id").primaryKey(),
    /** IANA time zone the window is evaluated in, e.g. `Europe/Berlin`. */
    timeZone: text("time_zone").notNull().default("UTC"),
    quietHoursEnabled: boolean("quiet_hours_enabled").notNull().default(false),
    /** `HH:MM` (24 h), inclusive start of the quiet window. */
    quietStart: text("quiet_start").notNull().default("22:00"),
    /** `HH:MM` (24 h), exclusive end of the quiet window (may be before start: spans midnight). */
    quietEnd: text("quiet_end").notNull().default("07:00"),
    /** Critical notifications skip quiet hours and digests. */
    criticalBypass: boolean("critical_bypass").notNull().default(true),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
);

/**
 * Per-channel delivery mode of a user: `instant` (default, a missing row),
 * or a periodic digest (`hourly` / `daily`). `respectQuietHours` opts the
 * channel out of the user's quiet window.
 */
export const notificationChannelDeliveryPrefs = pgTable(
  "notification_channel_delivery_prefs",
  {
    userId: text("user_id").notNull(),
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    mode: text("mode").notNull().default("instant"),
    /** `HH:MM` local time of the daily digest. */
    dailyAt: text("daily_at").notNull().default("09:00"),
    respectQuietHours: boolean("respect_quiet_hours").notNull().default(true),
    /**
     * What the person chose to receive on this channel. Null: they chose
     * nothing, so the channel's declared default applies.
     */
    filter: jsonb("filter").$type<ChannelFilter>(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.strategyQualifiedId] }),
  }),
);

/**
 * A notification held for digest delivery. Self-contained (the payload is a
 * snapshot) so retention sweeps of `notifications` never lose a held item.
 *
 * Exactly-once delivery across pods: the flush job CLAIMS rows with
 * `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)`, stamping a
 * claim token; only the claimant sends, then stamps `delivered_at`. A claim
 * older than the lease is reclaimable (a crashed pod never strands items).
 */
export const notificationDigestItems = pgTable(
  "notification_digest_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    /** The in-app notification this mirrors (no FK: the snapshot outlives it). */
    notificationId: uuid("notification_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    importance: text("importance").notNull().default("info"),
    /** Why it was held: `quiet-hours`, `hourly` or `daily`. */
    heldBy: text("held_by").notNull(),
    /** When the digest containing it becomes due. */
    releaseAt: timestamp("release_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    claimedAt: timestamp("claimed_at"),
    claimToken: text("claim_token"),
    deliveredAt: timestamp("delivered_at"),
    attempts: integer("attempts").notNull().default(0),
  },
  (t) => ({
    dueIdx: index("notification_digest_items_due_idx").on(
      t.deliveredAt,
      t.releaseAt,
    ),
    userStrategyIdx: index("notification_digest_items_user_strategy_idx").on(
      t.userId,
      t.strategyQualifiedId,
    ),
  }),
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Threaded updates
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * The external root message of a thread, per (thread, channel, recipient):
 * Slack `ts` + channel, Telegram `message_id`, an email `Message-ID`. Updates
 * of the same incident / maintenance reply to it. `thread_key` is the
 * notification `collapseKey`.
 */
export const notificationThreadMessages = pgTable(
  "notification_thread_messages",
  {
    threadKey: text("thread_key").notNull(),
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    userId: text("user_id").notNull(),
    externalId: text("external_id").notNull(),
    externalMeta: jsonb("external_meta").$type<Record<string, string>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.threadKey, t.strategyQualifiedId, t.userId],
    }),
    updatedIdx: index("notification_thread_messages_updated_idx").on(
      t.updatedAt,
    ),
  }),
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Interactive buttons (acknowledge)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Server-side handle behind a button. The button only carries this row's id
 * (a UUID: unguessable, 36 chars, fits Telegram's 64-byte callback_data); the
 * action and its parameters never travel through the chat platform.
 */
export const notificationInteractionActions = pgTable(
  "notification_interaction_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Registered action id, e.g. `triage.acknowledge`. */
    actionId: text("action_id").notNull(),
    params: jsonb("params").$type<Record<string, unknown>>().notNull(),
    /** Version of the action's `params` schema the row was written with (migrated on read). */
    paramsVersion: integer("params_version").notNull().default(1),
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    recipientUserId: text("recipient_user_id").notNull(),
    notificationId: uuid("notification_id"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    expiresIdx: index("notification_interaction_actions_expires_idx").on(
      t.expiresAt,
    ),
  }),
);

/**
 * Chat-platform identity -> Checkstack user, per channel. Created only by the
 * signed-in recipient of a button confirming the code the unlinked click
 * replied with (`coreServices.verification`, purpose `notification.chat-link`),
 * so a click is never attributed to a user who did not prove they own the chat
 * account.
 */
export const notificationChannelIdentities = pgTable(
  "notification_channel_identities",
  {
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    externalUserId: text("external_user_id").notNull(),
    userId: text("user_id").notNull(),
    displayName: text("display_name"),
    linkedAt: timestamp("linked_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.strategyQualifiedId, t.externalUserId] }),
    userIdx: index("notification_channel_identities_user_idx").on(t.userId),
  }),
);

/**
 * A Checkstack user's claim on a chat account that clicked a TEAM channel
 * button while unlinked. Opening the click's private link signed in records
 * the claim; the chat account's NEXT click then gets a code bound to the
 * claiming user, in a reply that names them. So the code is redeemable only by
 * the account that claimed it, and the chat account sees whom it is about to
 * act as before it gets a code. One claim per chat account (a later claim
 * replaces it); spent when the next click issues the code.
 */
export const notificationChatLinkClaims = pgTable(
  "notification_chat_link_claims",
  {
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    externalUserId: text("external_user_id").notNull(),
    userId: text("user_id").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.strategyQualifiedId, t.externalUserId] }),
    expiresIdx: index("notification_chat_link_claims_expires_idx").on(
      t.expiresAt,
    ),
  }),
);

/** Seen signed interaction deliveries, so a captured request cannot be replayed. */
export const notificationInteractionReplays = pgTable(
  "notification_interaction_replays",
  {
    replayKey: text("replay_key").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => ({
    expiresIdx: index("notification_interaction_replays_expires_idx").on(
      t.expiresAt,
    ),
  }),
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Team channels: a team's shared destinations and what the team follows
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * A team's destination on one channel (a Slack channel webhook, a mailing
 * list, a Backstage group). Managers of the team (and notification admins)
 * configure it; nothing is delivered until a code sent there was typed back
 * (`verified_at`). Changing the address clears the verification.
 *
 * `team_id` is an auth team id (no FK: another plugin's table). Deleting the
 * team removes its rows (see the `teamDeleted` listener).
 */
export const notificationTeamChannels = pgTable(
  "notification_team_channels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: text("team_id").notNull(),
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    name: text("name").notNull(),
    /** The strategy's versioned team address (`{ version, data }`). */
    address: jsonb("address").$type<{ version: number; data: unknown }>().notNull(),
    enabled: boolean("enabled").notNull().default(true),
    verifiedAt: timestamp("verified_at"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    lastDeliveredAt: timestamp("last_delivered_at"),
    /** Last failed send, already passed through `extractErrorMessage`. */
    lastError: text("last_error"),
    /**
     * Delivery schedule, the same choices a person has per channel: `instant`
     * (default), or an `hourly` / `daily` digest. Held items live in
     * `notification_digest_items` under the recipient `team-channel:<id>`.
     */
    deliveryMode: text("delivery_mode")
      .$type<"instant" | "hourly" | "daily">()
      .notNull()
      .default("instant"),
    /** `HH:MM` local time of the daily digest. */
    dailyAt: text("daily_at").notNull().default("09:00"),
    /** IANA time zone of the quiet window and the daily digest. */
    timeZone: text("time_zone").notNull().default("UTC"),
    quietHoursEnabled: boolean("quiet_hours_enabled").notNull().default(false),
    /** `HH:MM` (24 h), inclusive start of the quiet window. */
    quietStart: text("quiet_start").notNull().default("22:00"),
    /** `HH:MM` (24 h), exclusive end of the quiet window. */
    quietEnd: text("quiet_end").notNull().default("07:00"),
    /** Critical notifications skip quiet hours and digests. */
    criticalBypass: boolean("critical_bypass").notNull().default(true),
  },
  (t) => ({
    teamIdx: index("notification_team_channels_team_idx").on(t.teamId),
  }),
);

/** What a team follows or muted: the same shape as `notification_follows`. */
export const notificationTeamFollows = pgTable(
  "notification_team_follows",
  {
    teamId: text("team_id").notNull(),
    targetTypeId: text("target_type_id").notNull(),
    resourceKey: text("resource_key").notNull(),
    mode: text("mode").$type<"follow" | "mute">().notNull(),
    alertTypeIds: text("alert_type_ids").array(),
    minImportance: text("min_importance")
      .$type<"info" | "warning" | "critical">()
      .notNull()
      .default("info"),
    environmentIds: text("environment_ids").array(),
    includeUnscoped: boolean("include_unscoped").notNull().default(true),
    label: text("label"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.teamId, t.targetTypeId, t.resourceKey] }),
    resourceIdx: index("notification_team_follows_resource_idx").on(
      t.targetTypeId,
      t.resourceKey,
    ),
  }),
);

/** Thread roots of team channels: one per (thread, team channel). */
export const notificationTeamThreadMessages = pgTable(
  "notification_team_thread_messages",
  {
    threadKey: text("thread_key").notNull(),
    teamChannelId: uuid("team_channel_id")
      .notNull()
      .references(() => notificationTeamChannels.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    externalMeta: jsonb("external_meta").$type<Record<string, string>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.threadKey, t.teamChannelId] }),
    updatedIdx: index("notification_team_thread_messages_updated_idx").on(
      t.updatedAt,
    ),
  }),
);

/**
 * One send to a team channel. With an idempotency key (a retried dispatch) the
 * unique index makes a second send of the same notification to the same
 * channel a no-op: the row is claimed BEFORE sending.
 */
export const notificationTeamDeliveries = pgTable(
  "notification_team_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamChannelId: uuid("team_channel_id")
      .notNull()
      .references(() => notificationTeamChannels.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key"),
    alertTypeId: text("alert_type_id").notNull(),
    title: text("title").notNull(),
    status: notificationDeliveryStatusEnum("status").notNull(),
    errorMessage: text("error_message"),
    attemptedAt: timestamp("attempted_at").defaultNow().notNull(),
    /** The thread the message belongs to: a newer one replaces its retry. */
    threadKey: text("thread_key"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    threadIdx: index("notification_team_deliveries_thread_idx").on(
      t.teamChannelId,
      t.threadKey,
      t.createdAt,
    ),
    dedupe: uniqueIndex("notification_team_deliveries_dedupe_idx")
      .on(t.teamChannelId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    channelAttemptedIdx: index(
      "notification_team_deliveries_channel_attempted_idx",
    ).on(t.teamChannelId, t.attemptedAt),
    attemptedIdx: index("notification_team_deliveries_attempted_idx").on(
      t.attemptedAt,
    ),
  }),
);

/**
 * A person's proven address on a channel that reaches people by a personal
 * address (`NotificationStrategy.personal`, e.g. a Backstage user ref). One row
 * per (user, channel). Only `active` rows are delivered to.
 *
 * - `active`: proven by sign-in, a code, an admin-vouched mapping, or kept from
 *   an older release (`source` says which).
 * - `suggested`: a directory match the person has not answered yet.
 * - `paused`: was active; the directory no longer confirms it (`reason`).
 * - `declined`: the person said "Not me" to the suggestion `address_key`.
 */
export const notificationPersonalIdentities = pgTable(
  "notification_personal_identities",
  {
    userId: text("user_id").notNull(),
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    status: text("status")
      .$type<"active" | "suggested" | "paused" | "declined">()
      .notNull(),
    /** The address, shaped by the strategy's `personal.address` schema. */
    address: jsonb("address").$type<unknown>().notNull(),
    /** Conflict key: two people never share an active address. */
    addressKey: text("address_key").notNull(),
    source: text("source")
      .$type<
        "login" | "code" | "vouched" | "legacy" | "legacy-guess" | "discovery"
      >()
      .notNull(),
    /** The match rule that produced it (`email:<field>` / `account:<provider>:<field>`), if any. */
    matchedBy: text("matched_by"),
    /** The directory's display name for the address. */
    displayName: text("display_name"),
    reason: text("reason"),
    /** The suggestion was vouched for by an admin mapping (turn on without a code). */
    vouched: boolean("vouched").notNull().default(false),
    snoozedUntil: timestamp("snoozed_until"),
    /** When the person was told about the suggestion / pause in-app. */
    promptedAt: timestamp("prompted_at"),
    verifiedAt: timestamp("verified_at"),
    checkedAt: timestamp("checked_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.strategyQualifiedId] }),
    strategyKeyIdx: index("notification_personal_identities_key_idx").on(
      t.strategyQualifiedId,
      t.addressKey,
    ),
    /** One person per active address, whichever path connects it. */
    activeAddressUq: uniqueIndex("notification_personal_identities_active_uq")
      .on(t.strategyQualifiedId, t.addressKey)
      .where(sql`${t.status} = 'active'`),
    strategyStatusIdx: index("notification_personal_identities_status_idx").on(
      t.strategyQualifiedId,
      t.status,
    ),
  }),
);

/**
 * In-flight sign-ins to an outside system (OpenID Connect with PKCE) that prove
 * a personal address, or an admin's Test sign-in. Single use: the callback
 * deletes the row it consumes. The verifier never leaves the server.
 */
export const notificationIdentitySignIns = pgTable(
  "notification_identity_sign_ins",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    strategyQualifiedId: text("strategy_qualified_id").notNull(),
    mode: text("mode").$type<"connect" | "test">().notNull(),
    codeVerifier: text("code_verifier").notNull(),
    nonce: text("nonce").notNull(),
    returnUrl: text("return_url").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => ({
    expiresIdx: index("notification_identity_sign_ins_expires_idx").on(
      t.expiresAt,
    ),
  }),
);

/**
 * One external-audience fan-out (status page subscribers, ...) per (sink,
 * idempotency key). A sink is identified by the `resourceType` it declares, so
 * two sinks that share a key still each claim once. `notifyFollowers` claims
 * (resource type, key) BEFORE calling that sink, so a retried dispatch with the
 * same key reaches no sink twice, on any pod. A failed send releases its claim
 * so a later retry attempts it again instead of marking it done. Rows are
 * pruned after the team delivery retention window.
 */
export const notificationAudienceDispatches = pgTable(
  "notification_audience_dispatches",
  {
    resourceType: text("resource_type").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.resourceType, t.idempotencyKey] }),
    createdIdx: index("notification_audience_dispatches_created_idx").on(t.createdAt),
  }),
);
