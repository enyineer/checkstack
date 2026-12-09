import { z } from "zod";
import {
  PaginationInput as CanonicalPaginationInput,
  ResourceIdSchema,
} from "@checkstack/common";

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
  kind: z.string().regex(NAMESPACED_KIND_PATTERN, {
    message: "Subject kind must be namespaced as '<pluginId>.<localKind>'",
  }),
  /** Stable identifier for the subject within its kind. */
  id: ResourceIdSchema.describe("Stable id of the subject within its kind."),
  /** Human-readable display name. */
  name: z.string().describe("Display name of the subject."),
  /** Optional deep link to the subject. Recipients without UI access (text channels) just show the name. */
  url: z.string().optional().describe("Deep link to the subject."),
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
export const NotificationGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  ownerPlugin: z.string(),
  createdAt: z.coerce.date(),
});
export type NotificationGroup = z.infer<typeof NotificationGroupSchema>;

// User subscription to a notification group
export const NotificationSubscriptionSchema = z.object({
  userId: z.string(),
  groupId: z.string(),
  subscribedAt: z.coerce.date(),
});
export type NotificationSubscription = z.infer<
  typeof NotificationSubscriptionSchema
>;

// Enriched subscription with group details for display
export const EnrichedSubscriptionSchema = z.object({
  groupId: z.string(),
  groupName: z.string(),
  groupDescription: z.string(),
  ownerPlugin: z.string(),
  subscribedAt: z.coerce.date(),
});
export type EnrichedSubscription = z.infer<typeof EnrichedSubscriptionSchema>;

/**
 * Structural inheritance map for a single (targetTypeId, resourceKey).
 *
 * For every subscription spec registered against the target, describes the
 * spec's own (primary) group id and the parent groups a subscription would
 * be inherited from (e.g. a system's parent catalog groups). Purely
 * structural - the same answer for every user; per-user "am I subscribed?"
 * flags come from `getMySubscriptionStatus`, keyed on these group ids.
 *
 * The frontend bell folds `inheritance[].groupId` into its status batch and
 * renders an "Inherited from: <label>" hint at the more granular resource's
 * row while still letting the user subscribe to the resource directly.
 */
export const SubscriptionInheritanceEntrySchema = z.object({
  /** The spec these inheritance sources belong to. */
  specId: z.string(),
  /** The primary group id for this (spec x resource). */
  groupId: z.string(),
  /** Parent groups whose subscription reaches this resource by inheritance. */
  inheritance: z.array(
    z.object({
      /** Derived parent group id (`<ownerPlugin>.<localId>.<parentKey>`). */
      groupId: z.string(),
      /** Human-friendly parent label (parent resource's display label). */
      label: z.string(),
    }),
  ),
});
export type SubscriptionInheritanceEntry = z.infer<
  typeof SubscriptionInheritanceEntrySchema
>;

export const SubscriptionInheritanceSchema = z.array(
  SubscriptionInheritanceEntrySchema,
);
export type SubscriptionInheritance = z.infer<
  typeof SubscriptionInheritanceSchema
>;

// Retention settings
export const RetentionSettingsSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(1)
    .max(365)
    .describe("Delete notifications older than this many days."),
  enabled: z.boolean().describe("Whether old notifications are cleaned up."),
});
export type RetentionSettings = z.infer<typeof RetentionSettingsSchema>;

// --- Input Schemas ---

// Notification list input — extends the canonical `PaginationInput` from
// `@checkstack/common` with the notification-specific `unreadOnly` filter.
// Compose with `.extend({...})` to add further domain filters; do NOT
// redefine the base `limit` / `offset` fields.
export const ListNotificationsInputSchema = CanonicalPaginationInput.extend({
  unreadOnly: z.boolean().default(false).describe("Only unread notifications."),
});
export type ListNotificationsInput = z.infer<typeof ListNotificationsInputSchema>;

// --- Delivery attempt schemas ---

/**
 * Outcome of one external `strategy.send(...)` call. Visibility-only —
 * `failure` here is a final, surfaced outcome (no retries in v1).
 */
export const DeliveryAttemptStatusSchema = z.enum(["success", "failure"]);
export type DeliveryAttemptStatus = z.infer<typeof DeliveryAttemptStatusSchema>;

/**
 * One row from `notification_delivery_attempts`. Mirrors the Drizzle
 * table 1:1 — keep these in sync; the schema-drift CI check (Phase 10)
 * will catch column-name skew once it lands.
 */
export const DeliveryAttemptSchema = z.object({
  id: z.string().uuid(),
  notificationId: z.string().uuid(),
  /** Qualified strategy id, e.g. `notification-discord.send`. */
  strategyQualifiedId: z.string(),
  attemptedAt: z.coerce.date(),
  status: DeliveryAttemptStatusSchema,
  /** Sanitised via `extractErrorMessage` on the backend before persistence. */
  errorMessage: z.string().nullable(),
  /** Wall-clock duration of the `send()` call in milliseconds. */
  durationMs: z.number().int().min(0),
});
export type DeliveryAttempt = z.infer<typeof DeliveryAttemptSchema>;

/**
 * Input shape for `getDeliveryAttempts`. Extends the canonical
 * `PaginationInput` with an optional `notificationId` filter — when
 * supplied, results are scoped to that notification; otherwise the
 * caller gets every attempt across the system (newest first), useful
 * for admin "recent failures" dashboards.
 */
export const ListDeliveryAttemptsInputSchema = CanonicalPaginationInput.extend({
  notificationId: z
    .string()
    .uuid()
    .optional()
    .describe("Only attempts for this notification."),
});
export type ListDeliveryAttemptsInput = z.infer<
  typeof ListDeliveryAttemptsInputSchema
>;
