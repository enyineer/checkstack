import { z } from "zod";
import {
  PaginationInput as CanonicalPaginationInput,
  ResourceIdSchema,
} from "@checkstack/common";
import { NotificationDetailsSchema } from "./notification-times";

// Notification importance levels
export const ImportanceSchema = z.enum(["info", "warning", "critical"]);
export type Importance = z.infer<typeof ImportanceSchema>;

// Optional health/status hint for affected subjects.
export const SubjectStatusSchema = z.enum([
  "healthy",
  "unhealthy",
  "degraded",
  "unknown",
]);
export type SubjectStatus = z.infer<typeof SubjectStatusSchema>;

// Notification action for CTA buttons
export const NotificationActionSchema = z.object({
  label: z.string().describe("Text of the action button."),
  url: z.string().describe("Link the action button opens."),
});
export type NotificationAction = z.infer<typeof NotificationActionSchema>;

/**
 * An entity affected by a notification (e.g., a system impacted by an
 * incident, or a system on which a shared healthcheck is failing).
 *
 * Subjects render as chips in-app and as native rich elements per
 * notification strategy (e.g., Slack section, Discord embed field, SMTP
 * card). When a notification has no canonical parent CTA (`action` is
 * null), the subjects' URLs are the user's only navigation path.
 *
 * `kind` is an open string so plugins can introduce their own subject
 * types. To prevent clashes between plugins, kinds MUST be namespaced as
 * `<pluginId>.<localKind>` (e.g., `catalog.system`, `incident.incident`,
 * `healthcheck.healthcheck`). Frontend rendering metadata (icon, label)
 * is provided via the plugin-extensible subject-kind registry in
 * `@checkstack/notification-frontend`; unknown kinds fall back to a
 * generic chip with the subject's `name`.
 */
const NAMESPACED_KIND_PATTERN = /^[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/;

export const NotificationSubjectSchema = z.object({
  /**
   * Plugin-namespaced discriminator: `<pluginId>.<localKind>`.
   * Plugins register icon/label for their kinds in the frontend registry.
   */
  kind: z.string().max(200).regex(NAMESPACED_KIND_PATTERN, {
    message: "Subject kind must be namespaced as '<pluginId>.<localKind>'",
  }),
  /** Stable identifier for the subject within its kind. */
  id: ResourceIdSchema.describe("Stable id of the subject within its kind."),
  /** Human-readable display name. */
  name: z.string().max(1000).describe("Display name of the subject."),
  /** Optional deep link to the subject. Recipients without UI access (text channels) just show the name. */
  url: z.string().max(2000).optional().describe("Deep link to the subject."),
  /**
   * Optional health/status hint, used to color the chip and add an icon.
   * Strategies that cannot render color simply ignore it.
   */
  status: SubjectStatusSchema.optional(),
});
export type NotificationSubject = z.infer<typeof NotificationSubjectSchema>;

// Core notification schema
export const NotificationSchema = z.object({
  id: z.string().uuid(),
  userId: z.string(),
  title: z.string(),
  /** Notification body (supports markdown) */
  body: z.string(),
  /** Primary action button */
  action: NotificationActionSchema.optional(),
  importance: ImportanceSchema,
  isRead: z.boolean(),
  /**
   * Collapse key shared by related notifications. Frontend collapses rows
   * with the same (userId, collapseKey) into one card with a "+N updates"
   * badge. Examples: "incident.<id>", "healthcheck.<id>".
   */
  collapseKey: z.string().optional(),
  /** Affected entities (renders as chips / native rich elements). */
  subjects: z.array(NotificationSubjectSchema).optional(),
  /** Times the reader's side writes in the reader's own time zone. */
  details: NotificationDetailsSchema.optional(),
  createdAt: z.coerce.date(),
});
export type Notification = z.infer<typeof NotificationSchema>;

/**
 * One collapsed card of the inbox: every notification that shares a
 * `collapseKey` (or a lone notification without one). The inbox is paginated
 * over THESE, so a card's "+N updates" count and timeline are always complete
 * (paginating raw rows and grouping them client-side split a card across pages).
 */
export const NotificationThreadSchema = z.object({
  /** Collapse key, or the notification id when the notification has none. Pass it as `threadKey`. */
  key: z.string(),
  /** Newest notification of the thread; drives the card's title, body and action. */
  representative: NotificationSchema,
  /** Every notification in the thread (matching the unread filter when set). */
  count: z.number().int().min(1),
  /** How many of them are unread. */
  unreadCount: z.number().int().min(0),
  /**
   * The newest members, newest first, capped at `THREAD_MEMBER_LIMIT`.
   * `count` is always the full size; compare it to `notifications.length`
   * to tell the timeline is partial.
   */
  notifications: z.array(NotificationSchema),
});
export type NotificationThread = z.infer<typeof NotificationThreadSchema>;

/** Most members returned per thread by `getNotificationThreads`. */
export const THREAD_MEMBER_LIMIT = 25;

// Notification group schema (namespaced: "pluginId.groupName")
export const ListNotificationsInputSchema = CanonicalPaginationInput.extend({
  unreadOnly: z.boolean().default(false).describe("Only unread notifications."),
});
export type ListNotificationsInput = z.infer<typeof ListNotificationsInputSchema>;

// --- Delivery attempt schemas ---

/**
 * Outcome of one external `strategy.send(...)` call. `success` with an
 * `errorMessage` means that nothing was sent, because it was no longer needed
 * (somebody already took care of the alert); the message says why.
 */
export const DeliveryAttemptStatusSchema = z.enum(["success", "failure"]);
export type DeliveryAttemptStatus = z.infer<typeof DeliveryAttemptStatusSchema>;

/**
 * One row from `notification_delivery_attempts`, with the person and the
 * notification it was about.
 */
export const DeliveryAttemptSchema = z.object({
  id: z.string().uuid(),
  notificationId: z.string().uuid(),
  /** Qualified strategy id, e.g. `notification-discord.send`. */
  strategyQualifiedId: z.string(),
  attemptedAt: z.coerce.date(),
  status: DeliveryAttemptStatusSchema,
  /** Sanitized via `extractErrorMessage` on the backend before persistence. */
  errorMessage: z
    .string()
    .nullable()
    .describe(
      "Why it failed. With status `success`: why nothing was sent, because the message was no longer needed. `null` when it was delivered.",
    ),
  /** Wall-clock duration of the `send()` call in milliseconds. */
  durationMs: z.number().int().min(0),
  /** Who should have got it. `null` when the account no longer exists. */
  recipientName: z.string().nullable(),
  /** Title of the notification that was sent. */
  notificationTitle: z.string().nullable(),
});
export type DeliveryAttempt = z.infer<typeof DeliveryAttemptSchema>;

/**
 * Input shape for `getDeliveryAttempts`. Extends the canonical
 * `PaginationInput` with optional filters, all applied server-side before
 * paging: `notificationId` (one notification), `strategyQualifiedId` (one
 * channel), `status` (success / failure) and a `from` / `to` time range.
 * Without filters the caller gets every attempt across the system (newest
 * first), useful for admin "recent failures" dashboards.
 */
export const ListDeliveryAttemptsInputSchema = CanonicalPaginationInput.extend({
  notificationId: z
    .string()
    .uuid()
    .optional()
    .describe("Only attempts for this notification."),
  strategyQualifiedId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe(
      "Only attempts through this delivery channel, e.g. `notification-slack.slack`. Find ids with notification.getDeliveryStrategies.",
    ),
  status: DeliveryAttemptStatusSchema.optional().describe(
    "Only attempts with this outcome.",
  ),
  from: z.coerce
    .date()
    .optional()
    .describe("Only attempts at or after this time (RFC 3339)."),
  to: z.coerce
    .date()
    .optional()
    .describe("Only attempts before this time (RFC 3339)."),
});
export type ListDeliveryAttemptsInput = z.infer<
  typeof ListDeliveryAttemptsInputSchema
>;

// ─── Delivery schedule: quiet hours and digests ──────────────────────────────

export const DeliveryModeSchema = z.enum(["instant", "hourly", "daily"]);
export type DeliveryMode = z.infer<typeof DeliveryModeSchema>;

/** `HH:MM`, 24 h. */
export const TimeOfDaySchema = z
  .string()
  .max(5)
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24 h HH:MM, e.g. 07:30");

/** An IANA time zone name, e.g. `Europe/Berlin`. */
export const TimeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(
    (value) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    },
    { message: "Unknown time zone; use an IANA name such as Europe/Berlin" },
  );

export const QuietHoursSchema = z.object({
  enabled: z
    .boolean()
    .describe("Hold non-critical notifications on your external channels during the window."),
  timeZone: TimeZoneSchema.describe(
    "IANA time zone the window is evaluated in, e.g. Europe/Berlin.",
  ),
  start: TimeOfDaySchema.describe("Window start (inclusive), local time."),
  end: TimeOfDaySchema.describe(
    "Window end (exclusive), local time. Earlier than the start means the window spans midnight.",
  ),
  criticalBypass: z
    .boolean()
    .describe(
      "Deliver critical notifications immediately, even during quiet hours and on digest channels.",
    ),
});
export type QuietHours = z.infer<typeof QuietHoursSchema>;

export const ChannelScheduleSchema = z.object({
  strategyId: ResourceIdSchema.describe(
    "Delivery strategy id, from notification.getUserDeliveryChannels.",
  ),
  mode: DeliveryModeSchema.describe(
    "instant: deliver right away. hourly / daily: collect notifications and deliver one digest.",
  ),
  dailyAt: TimeOfDaySchema.describe(
    "Local time the daily digest goes out (only used when mode is daily).",
  ),
  respectQuietHours: z
    .boolean()
    .describe("Whether quiet hours also apply to this channel."),
});
export type ChannelSchedule = z.infer<typeof ChannelScheduleSchema>;

export const DeliveryScheduleSchema = z.object({
  quietHours: QuietHoursSchema,
  channels: z.array(
    ChannelScheduleSchema.extend({
      displayName: z.string(),
      /** Notifications currently held for the next digest of this channel. */
      pendingCount: z.number().int().min(0),
    }),
  ),
});
export type DeliverySchedule = z.infer<typeof DeliveryScheduleSchema>;

// ─── Linked chat accounts (identity behind interactive buttons) ──────────────

export const LinkedChatAccountSchema = z.object({
  strategyId: ResourceIdSchema,
  channelName: z.string(),
  externalUserId: z.string(),
  displayName: z.string().nullable(),
  linkedAt: z.coerce.date(),
});

/**
 * A pending chat-account link, as the signed-in person sees it. The code that
 * confirms it was shown only to the chat account in the click reply, and only
 * the Checkstack user the button was sent to may confirm it.
 */
export const ChatLinkRequestSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("pending"),
    id: ResourceIdSchema,
    strategyId: ResourceIdSchema,
    channelName: z.string(),
    externalUserId: z.string(),
    displayName: z.string().nullable(),
    expiresAt: z.coerce.date(),
    attemptsLeft: z.number().int().min(0).max(10),
  }),
  /** The link was issued for another Checkstack account. */
  z.object({ status: z.literal("other-user") }),
  /** Unknown, used, expired or locked: click the button again for a new code. */
  z.object({ status: z.literal("expired") }),
]);
export type ChatLinkRequest = z.infer<typeof ChatLinkRequestSchema>;

/** Result of claiming a team channel click's chat account. */
export const ClaimChatLinkResultSchema = z.discriminatedUnion("status", [
  /** Claimed: click the button in chat again to get a code bound to you. */
  z.object({ status: z.literal("claimed"), channelName: z.string() }),
  /** Unknown, used or expired: click the button again for a new link. */
  z.object({ status: z.literal("expired") }),
]);
export type ClaimChatLinkResult = z.infer<typeof ClaimChatLinkResultSchema>;

export const ConfirmChatLinkResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("linked") }),
  z.object({
    status: z.literal("wrong-code"),
    attemptsLeft: z.number().int().min(0).max(10),
  }),
  z.object({
    status: z.enum(["expired", "locked", "other-user", "linked-to-other-user"]),
  }),
]);
export type ConfirmChatLinkResult = z.infer<typeof ConfirmChatLinkResultSchema>;
