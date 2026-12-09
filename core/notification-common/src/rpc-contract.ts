import { z } from "zod";
import { notificationAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  createClientDefinition,
  PaginatedResult,
  proc,
  ResourceIdSchema,
} from "@checkstack/common";
import {
  NotificationSchema,
  NotificationThreadSchema,
  NotificationGroupSchema,
  EnrichedSubscriptionSchema,
  RetentionSettingsSchema,
  ListNotificationsInputSchema,
  NotificationSubjectSchema,
  DeliveryAttemptSchema,
  ListDeliveryAttemptsInputSchema,
  SubscriptionInheritanceSchema,
  DeliveryScheduleSchema,
  ChannelScheduleSchema,
  QuietHoursSchema,
  LinkedChatAccountSchema,
  ChatLinkRequestSchema,
} from "./schemas";

// Shared input fragments for the notify* procedures.
const NotificationActionInput = z
  .object({
    label: z.string().min(1).max(100).describe("Text of the action button."),
    url: z.string().min(1).max(2000).describe("Link the action button opens."),
  })
  .optional();
const NotificationCollapseKeyInput = z
  .string()
  .min(1)
  .max(200)
  .optional()
  .describe(
    "Optional collapse key. Notifications with the same (userId, collapseKey) collapse into one card on the frontend. Convention: '<pluginId>.<entityKind>.<entityId>'.",
  );
const NotificationFieldsInput = z
  .array(
    z.object({
      name: z.string().min(1).max(100).describe("Field label, e.g. 'Status'."),
      value: z.string().min(1).max(1000).describe("Field value, e.g. 'Investigating'."),
      inline: z.boolean().optional().describe("Hint that the field may share a row."),
    }),
  )
  .max(10)
  .optional()
  .describe(
    "Structured facts shown as native fields in external channels (Discord embed fields, Slack fields, Teams facts, email table). In-app notifications ignore them.",
  );
const NotificationImageUrlInput = z
  .string()
  .url()
  .max(2000)
  .optional()
  .describe("Optional http(s) image or chart URL shown in external channels that support images.");
const NotificationSubjectsInput = z
  .array(NotificationSubjectSchema)
  .min(1)
  .max(500)
  .describe(
    "Affected entities. Required so every dispatched notification can be cross-referenced with its subscription spec / resource. Renders as chips in-app and as native rich elements per strategy.",
  );

// ─── Subscription-spec / target contract types ───────────────────────────────

const SubscriptionDisplaySchema = z.object({
  title: z.string(),
  description: z.string(),
  iconName: z.string().optional(),
});

const SubscriptionSpecRecordSchema = z.object({
  specId: ResourceIdSchema,
  ownerPlugin: z.string(),
  localId: ResourceIdSchema,
  targetTypeId: ResourceIdSchema,
  display: SubscriptionDisplaySchema,
});

const NotificationTargetRecordSchema = z.object({
  targetTypeId: ResourceIdSchema,
  ownerPlugin: z.string(),
  resourceKind: z.string(),
  parentTargetTypeId: ResourceIdSchema.optional(),
  legacyGroupIdTemplate: z
    .string()
    .optional()
    .describe(
      "Template like 'catalog.system.{resourceKey}'. Backend substitutes {resourceKey} once per (spec × resource) to seed initial subscribers.",
    ),
});

const NotificationResourceSchema = z.object({
  resourceKey: z.string(),
  displayLabel: z.string(),
});

// Notification RPC Contract
export const notificationContract = {
  // ==========================================================================
  // USER NOTIFICATION ENDPOINTS (userType: "user")
  // ==========================================================================

  // Get current user's notifications (paginated)
  getNotifications: proc({
    ai: {
      effect: "read",
      description:
        "List the current user's in-app notifications, newest first, with optional unread-only filtering and paging. Use this to see what the user has been notified about.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  })
    .input(ListNotificationsInputSchema)
    .output(PaginatedResult(NotificationSchema)),

  // Get the current user's inbox as collapsed threads (paginated by thread)
  getNotificationThreads: proc({
    ai: {
      effect: "read",
      description:
        "List the current user's in-app notification inbox as collapsed threads (related updates such as one incident's timeline grouped together), newest thread first, with the update count and unread count of each thread. Prefer this over {{tool:notification.getNotifications}} to see what needs attention.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  })
    .input(ListNotificationsInputSchema)
    .output(PaginatedResult(NotificationThreadSchema)),

  // Get unread count for badge
  getUnreadCount: proc({
    ai: {
      effect: "read",
      description:
        "Get how many unread in-app notifications the current user has.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(z.object({ count: z.number().int().nonnegative() })),

  // Mark notification(s) as read
  markAsRead: proc({
    docs: {
      summary: "Mark one notification or a whole thread as read",
      sideEffects: [
        "Updates read state, invalidates the caller's notification caches and sends a realtime read signal to their open clients.",
      ],
      idempotent: true,
    },
    ai: {
      effect: "mutate",
      description:
        "Mark one notification as read, or all of the current user's notifications when no id is given. Find ids with {{tool:notification.getNotifications}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        id: z
          .string()
          .uuid()
          .optional()
          .describe("Notification to mark as read. Omit to mark all as read."),
        threadKey: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe(
            "Mark every notification of one inbox thread as read (the `key` from getNotificationThreads). Ignored when `id` is given.",
          ),
      })
    )
    .output(z.void()),

  // Delete a notification
  deleteNotification: proc({
    docs: {
      summary: "Delete one of the caller's notifications",
      sideEffects: [
        "Removes the notification from the caller's inbox and invalidates their notification caches.",
      ],
      notes: [
        "Scoped to the caller: you can only delete your own notifications.",
      ],
      idempotent: true,
    },
    ai: {
      effect: "destructive",
      description:
        "Delete one of the current user's notifications. Find the id with {{tool:notification.getNotifications}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: z.string().uuid().describe("Id of the notification to delete."),
      }),
    )
    .output(z.void()),

  // Delete a whole inbox thread
  deleteNotificationThread: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete every notification of one inbox thread of the current user. Find the thread key with {{tool:notification.getNotificationThreads}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        threadKey: z
          .string()
          .min(1)
          .max(300)
          .describe("The `key` of the thread, from getNotificationThreads."),
      }),
    )
    .output(z.void()),

  // ==========================================================================
  // GROUP & SUBSCRIPTION ENDPOINTS (userType: "user")
  // ==========================================================================

  // Get all available notification groups
  getGroups: proc({
    ai: {
      effect: "read",
      description:
        "List the notification groups the user can see (for example per-system groups) with their ids and names. Use the group id with {{tool:notification.subscribe}} or {{tool:notification.unsubscribe}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [],
    accessNote: {
      summary:
        "handler-filtered: a user or application only sees groups whose owning " +
        "resource (e.g. a catalog system or group) it can READ, as decided by the " +
        "plugin owning that notification target; groups with no owning resource " +
        "and service callers are unfiltered.",
    },
  }).output(z.array(NotificationGroupSchema)),

  // Get current user's subscriptions with group details
  getSubscriptions: proc({
    ai: {
      effect: "read",
      description:
        "List the current user's notification subscriptions with details of each subscribed group.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(z.array(EnrichedSubscriptionSchema)),

  // Subscribe to a notification group
  subscribe: proc({
    docs: {
      summary: "Subscribe the caller to a notification group",
      sideEffects: [
        "Adds the subscription and invalidates the caller's cached subscriptions.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The group does not exist or the caller cannot read the resource it belongs to." },
      ],
      idempotent: true,
    },
    ai: {
      effect: "mutate",
      description:
        "Subscribe the current user to a notification group so they receive its notifications. Find group ids with {{tool:notification.getGroups}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
    accessNote: {
      summary:
        "handler-enforced: subscribing to a group tied to a resource the caller " +
        "cannot READ is answered as NOT_FOUND. Delivery re-checks read access, so " +
        "a subscriber who loses access stops receiving notifications.",
    },
  })
    .input(
      z.object({
        groupId: ResourceIdSchema
          .describe("Id of the notification group, from notification.getGroups."),
      }),
    )
    .output(z.void()),

  // Unsubscribe from a notification group
  unsubscribe: proc({
    docs: {
      summary: "Unsubscribe the caller from a notification group",
      sideEffects: [
        "Removes the subscription and invalidates the caller's cached subscriptions.",
      ],
      idempotent: true,
    },
    ai: {
      effect: "mutate",
      description:
        "Unsubscribe the current user from a notification group. Find subscribed group ids with {{tool:notification.getSubscriptions}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        groupId: ResourceIdSchema
          .describe("Id of the notification group, from notification.getGroups."),
      }),
    )
    .output(z.void()),

  /**
   * Bulk subscription-status lookup for the current user. Used by the
   * generic `<SubscriptionRow>` component when several specs from
   * different plugins render against the same resource — each spec's row
   * needs to know "am I subscribed to this groupId?" but doing N
   * roundtrips would be wasteful. Pass every candidate groupId in one
   * call and receive a map back.
   */
  getMySubscriptionStatus: proc({
    ai: {
      effect: "read",
      description:
        "Check in one call whether the current user is subscribed to each of a list of group ids. Returns a map of group id to true or false.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  })
    .route({ method: "POST" })
    .input(
      z.object({
        groupIds: z.array(ResourceIdSchema)
          .max(500)
          .describe("Group ids to check."),
      }),
    )
    .output(z.record(z.string(), z.boolean())),

  // ==========================================================================
  // ADMIN SETTINGS ENDPOINTS (userType: "user" with admin access)
  // ==========================================================================

  // Get retention schema for DynamicForm
  getRetentionSchema: proc({
    ai: {
      effect: "read",
      description:
        "Get the form schema describing the notification retention settings. Rarely needed; use {{tool:notification.getRetentionSettings}} for the values.",
    },
    operationType: "query",
    userType: "user",
    access: [notificationAccess.admin],
  }).output(z.record(z.string(), z.unknown())),

  // Get retention settings
  getRetentionSettings: proc({
    ai: {
      effect: "read",
      description:
        "Get how long notifications are retained before cleanup.",
    },
    operationType: "query",
    userType: "user",
    access: [notificationAccess.admin],
  }).output(RetentionSettingsSchema),

  // Update retention settings
  setRetentionSettings: proc({
    ai: {
      effect: "mutate",
      description:
        "Change the notification retention settings. Read the current values with {{tool:notification.getRetentionSettings}} first.",
    },
    operationType: "mutation",
    userType: "user",
    access: [notificationAccess.admin],
  })
    .input(RetentionSettingsSchema)
    .output(z.void()),

  /**
   * List per-channel delivery attempts (paginated, newest first).
   *
   * Admin-only visibility surface for external-delivery outcomes. Each
   * row corresponds to one `strategy.send(...)` call against an
   * external notification channel; failures expose the silent-failure
   * mode the dispatch loop swallowed pre-v1.
   *
   * When `notificationId` is supplied, results are scoped to that
   * notification; otherwise the caller sees every recent attempt
   * across the platform.
   *
   * Visibility-only — there is no retry mechanism in v1; a `failure`
   * here is a final outcome that an admin actions manually (re-trigger
   * the source event, fix the misconfigured channel, etc.).
   */
  getDeliveryAttempts: proc({
    ai: {
      effect: "read",
      description:
        "List per-channel delivery attempts (email, chat, webhook and so on) with their success or failure outcome, newest first. Use this to find out why a notification did not arrive; optionally scope to one notification id.",
    },
    operationType: "query",
    userType: "user",
    access: [notificationAccess.admin],
  })
    .input(ListDeliveryAttemptsInputSchema)
    .output(
      PaginatedResult(DeliveryAttemptSchema).extend({
        /** Exact per-outcome counts across ALL pages for the same filters. */
        statusCounts: z
          .object({ success: z.number(), failure: z.number() })
          .optional(),
      }),
    ),

  // ==========================================================================
  // BACKEND-TO-BACKEND TARGETS, RESOURCES AND SUBSCRIPTION SPECS (userType: "service")
  // ==========================================================================

  /**
   * Register (or update) a notification target type. Target owners call
   * this on startup. notification-backend persists the metadata + tracks
   * registered targets so it can route resource lifecycle events and
   * resolve dispatch parents. Idempotent.
   */
  registerNotificationTarget: proc({
    docs: {
      summary: "Register a kind of resource notifications can be about (service only)",
      description: "Called by a plugin at startup, for example catalog registering systems and groups as targets. Subscription specs and resources attach to a target type.",
      sideEffects: [
        "Stores or updates the target type record.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(NotificationTargetRecordSchema)
    .output(z.object({ success: z.boolean() })),

  /** Lists every registered target type — used by audit/settings UIs. */
  listNotificationTargets: proc({
    ai: {
      effect: "read",
      description:
        "List the registered notification target types (the kinds of resources notifications can be about, such as systems).",
    },
    operationType: "query",
    userType: "authenticated",
    access: [],
  }).output(z.array(NotificationTargetRecordSchema)),

  /**
   * Push (or refresh) a single resource of a target type. Owners call
   * this on resource creation and on rename. notification-backend
   * provisions a notification group for every registered spec whose
   * target matches, runs the legacy-migration seed if declared, and
   * stores the display label for audit UIs.
   */
  upsertNotificationResource: proc({
    docs: {
      summary: "Register or refresh one notifiable resource (service only)",
      description: "Called by the owning plugin when a resource appears or is renamed, so users can subscribe to it.",
      sideEffects: [
        "Stores the resource and provisions its per-spec subscription groups.",
      ],
      notes: [
        "Only the plugin that owns the target type may call it.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        targetTypeId: ResourceIdSchema,
        resource: NotificationResourceSchema,
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Bulk variant. Used by target owners on platform startup to seed all
   * existing resources at once without N round-trips.
   */
  upsertNotificationResources: proc({
    docs: {
      summary: "Register or refresh many notifiable resources at once (service only)",
      description: "Bulk form of `upsertNotificationResource` for backfills and syncs.",
      sideEffects: [
        "Stores the resources and provisions their per-spec subscription groups.",
      ],
      notes: [
        "Returns the number upserted.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        targetTypeId: ResourceIdSchema,
        resources: z.array(NotificationResourceSchema),
      }),
    )
    .output(z.object({ upserted: z.number() })),

  /**
   * Remove a resource — notification-backend deletes every group derived
   * from it across every registered spec whose target matches.
   */
  removeNotificationResource: proc({
    docs: {
      summary: "Remove a notifiable resource and its subscription groups (service only)",
      description: "Called by the owning plugin when a resource is deleted.",
      sideEffects: [
        "Deletes the resource and tears down its subscription groups.",
      ],
      notes: [
        "Returns how many groups were removed.",
        "Only the plugin that owns the target type may call it.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        targetTypeId: ResourceIdSchema,
        resourceKey: ResourceIdSchema,
      }),
    )
    .output(z.object({ removedGroups: z.number() })),

  /**
   * Replace the full parent set for a child resource. Owners call this
   * whenever a child's parents change — catalog calls it on
   * `addSystemToGroup` / `removeSystemFromGroup` / system create. The
   * dispatcher reads these edges (plus the spec→target mapping) at
   * dispatch time to compute inherited group ids without re-walking
   * through the owner.
   */
  setNotificationResourceParents: proc({
    docs: {
      summary: "Set a resource's parent edges for subscription inheritance (service only)",
      description: "Lets subscribers of a parent (for example a catalog group) receive notifications about its children. The child's existing parent edges are deleted and replaced by the list you send.",
      sideEffects: [
        "Replaces the child's parent edges used by the dispatcher.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        childTargetTypeId: ResourceIdSchema,
        childResourceKey: ResourceIdSchema,
        parents: z.array(
          z.object({
            parentTargetTypeId: ResourceIdSchema,
            parentResourceKey: ResourceIdSchema,
          }),
        ),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * List known resources for a target type. Read-only convenience used
   * by the settings page audit and by the spec-registration flow during
   * group provisioning.
   */
  listNotificationResources: proc({
    ai: {
      effect: "read",
      description:
        "List the known resources of one notification target type with their keys and labels. Find target type ids with {{tool:notification.listNotificationTargets}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [],
    accessNote: {
      summary:
        "handler-filtered: users and applications only see resources of the " +
        "target they can READ (per the owning plugin's resolver); services and " +
        "ungoverned targets are unfiltered.",
    },
  })
    .input(
      z.object({
        targetTypeId: ResourceIdSchema
          .describe("Target type id, from notification.listNotificationTargets."),
      }),
    )
    .output(z.array(NotificationResourceSchema)),

  /**
   * Register (or update) a notification subscription spec. Plugins call
   * this on startup once per spec they own. notification-backend joins
   * the spec against every existing resource of `targetTypeId` and
   * provisions per-resource groups. Idempotent.
   */
  registerSubscriptionSpec: proc({
    docs: {
      summary: "Register a subscribable notification type (service only)",
      description: "Called by a plugin at startup to declare a notification a user can subscribe to, with its display metadata and target type.",
      sideEffects: [
        "Stores or updates the spec record.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(SubscriptionSpecRecordSchema)
    .output(z.object({ success: z.boolean() })),

  /**
   * Returns every currently-registered spec. Used by the settings UI to
   * decorate subscription rows with display metadata even for plugins
   * whose frontend isn't loaded.
   */
  listSubscriptionSpecs: proc({
    ai: {
      effect: "read",
      description:
        "List every registered notification subscription spec with its display title and target type. Use this to see which kinds of notifications users can subscribe to.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [],
  }).output(z.array(SubscriptionSpecRecordSchema)),

  /**
   * Resolve the STRUCTURAL subscription-inheritance map for a single
   * resource of a target type. For every registered spec of the target,
   * returns the spec's primary group id plus the parent groups that a
   * subscription would be inherited from (e.g. a system's parent catalog
   * groups, via `notification_resource_parents`).
   *
   * Purely structural (target-graph shape + display labels), so the answer
   * is the same for every caller; per-user "am I subscribed?" flags stay in
   * `getMySubscriptionStatus`. The bell component folds the returned parent
   * group ids into that batch and renders an "Inherited from: <label>" hint
   * at the resource's row while still allowing a direct, resource-only
   * subscription.
   */
  resolveSubscriptionInheritance: proc({
    ai: {
      effect: "read",
      description:
        "For one resource of a target type, show which subscription groups apply and which parent groups a subscription is inherited from. Find target types with {{tool:notification.listNotificationTargets}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [],
  })
    .input(
      z.object({
        targetTypeId: ResourceIdSchema.describe("Target type id."),
        resourceKey: z.string().min(1).max(200).describe("Key of the resource."),
      }),
    )
    .output(SubscriptionInheritanceSchema),

  /**
   * The sanctioned dispatch path. Caller supplies a registered specId
   * and one or more resource keys; notification-backend resolves
   * primary group ids, walks the target's parent chain to compute
   * inherited group ids (joined against the same plugin's specs whose
   * target matches the parent target), unions subscribers, applies
   * `excludeUserIds`, and delivers.
   *
   * Enforcement:
   * - specId must exist and be owned by the calling service plugin.
   * - resourceKeys must reference resources currently registered for
   *   the spec's target — backend rejects unknown keys.
   */
  notifyForSubscription: proc({
    docs: {
      summary: "Notify everyone subscribed to given resources under a subscription spec",
      description: "Dispatches one notification to the subscribers of each resource (and of the parents they inherit through), minus `excludeUserIds`, limited to users who can read the resource. Find specs with `notification.listSubscriptionSpecs` and resource keys with `notification.listNotificationResources`.",
      sideEffects: [
        "Stores an in-app notification for each recipient, invalidates their notification caches and sends a realtime signal to their open clients.",
        "Delivers through each enabled external channel (email, chat) according to the recipient's own delivery preferences and schedule.",
        "Also dispatches to the spec's audience sinks.",
      ],
      notes: [
        "Returns `notifiedCount`; zero recipients is a success.",
        "A service caller may dispatch only under a spec owned by its own plugin.",
        "A non-service caller (for example an automation running as a service account) needs the notification send access rule.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The spec is not registered, or a resource key is not a known resource of its target type." },
      ],
      idempotent: false,
    },
    ai: {
      effect: "mutate",
      description:
        "Send a notification to the subscribers of a registered subscription spec for one or more resources. This notifies real people through their enabled channels. Find spec ids with {{tool:notification.listSubscriptionSpecs}} and resource keys with {{tool:notification.listNotificationResources}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [notificationAccess.send],
  })
    .input(
      z.object({
        specId: ResourceIdSchema
          .describe("Subscription spec id, from notification.listSubscriptionSpecs."),
        resourceKeys: z
          .array(z.string().min(1).max(200))
          .min(1)
          .max(1000)
          .describe("Keys of the resources the notification is about."),
        excludeUserIds: z.array(ResourceIdSchema)
          .max(10_000)
          .optional()
          .describe("Users who must not receive the notification."),
        title: z.string().min(1).max(300).describe("Notification title."),
        body: z
          .string()
          .max(20_000)
          .describe("Notification body (supports markdown)"),
        importance: z
          .enum(["info", "warning", "critical"])
          .optional()
          .describe("Severity of the message; defaults to 'info'."),
        action: NotificationActionInput,
        collapseKey: NotificationCollapseKeyInput,
        subjects: NotificationSubjectsInput,
        fields: NotificationFieldsInput,
        imageUrl: NotificationImageUrlInput,
        thread: z
          .object({
            event: z
              .enum(["start", "update", "resolve"])
              .describe(
                "Where this message sits in the thread: start (first), update (follow-up) or resolve (closing).",
              ),
          })
          .optional()
          .describe(
            "Thread the message on external channels, keyed on collapseKey (required with it). Follow-ups reply to the first message where the channel supports replies (Slack thread, Telegram reply, email References); resolve also marks the original. Omit for standalone messages.",
          ),
        acknowledge: z
          .object({
            actionId: z
              .string()
              .min(1)
              .max(100)
              .describe("A registered acknowledge action, e.g. triage.acknowledge."),
            params: z
              .record(z.string(), z.unknown())
              .describe("Parameters the action needs, validated by its owning plugin."),
          })
          .optional()
          .describe(
            "Add an Acknowledge button to external channels that support buttons (Slack, Discord, Telegram). A click is applied as the Checkstack user linked to the clicker, with their own permissions. Ignored when the action is unknown or the params are invalid.",
          ),
        originEnvironmentId: ResourceIdSchema
          .optional()
          .describe(
            "Catalog environment id this notification originated in, when the " +
              "source is an env-scoped change (a per-environment health " +
              "transition). Opaque to notification-backend; a group-scoped " +
              "audience sink (status page) uses it to drop a change that " +
              "happened in an environment the page does not publish. Omit for " +
              "env-less sources (incident, maintenance) and system-rollup " +
              "health notifications.",
          ),
      }),
    )
    .output(z.object({ notifiedCount: z.number() })),

  // Send an email to an ARBITRARY raw address that has NO auth account.
  // Unlike `sendTransactional` (which resolves recipients from auth accounts by
  // userId), this delivers straight to `to` via every enabled EMAIL strategy
  // (contactResolution "auth-email", e.g. SMTP). It is the primitive for
  // anonymous flows like status-page email subscribers.
  //
  // SECURITY: `userType: "service"` - callable ONLY by a trusted backend-to-
  // backend (service) principal, NEVER by an end user. Sending to an arbitrary
  // attacker-chosen `to` is an open-relay / email-bomb primitive; its only
  // legitimate caller is a platform plugin (the status-page subscriber mailer)
  // via its trusted service client. Gating it on `authenticated` +
  // `notification.send` would let any user holding that rule relay mail to any
  // address, so it is deliberately service-only. A mandatory `unsubscribeUrl` is
  // appended to every message.
  sendRawEmail: proc({
    docs: {
      summary: "Send an email to a raw address with no account (service only)",
      description: "Used for status page subscribers, who have no user account. Delivers through every enabled email channel and appends a mandatory unsubscribe link to the markdown body.",
      sideEffects: [
        "Sends the message through each enabled email delivery channel.",
      ],
      notes: [
        "Returns a per-channel result; a channel that is not configured is reported, not fatal.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        to: z.string().email().describe("Raw recipient email address"),
        subject: z.string().min(1).max(300),
        body: z.string().max(100_000).describe("Email body (supports markdown)"),
        unsubscribeUrl: z
          .string()
          .url()
          .describe("Mandatory unsubscribe link appended to the message"),
        importance: z.enum(["info", "warning", "critical"]).optional(),
      }),
    )
    .output(
      z.object({
        deliveredCount: z
          .number()
          .describe("Number of email strategies that delivered successfully"),
        results: z.array(
          z.object({
            strategyId: ResourceIdSchema,
            success: z.boolean(),
            error: z.string().optional(),
          }),
        ),
      }),
    ),

  // Send transactional notification via ALL enabled strategies.
  // userType "authenticated" + access gate: trusted services bypass checks
  // (short-circuit), while a service-account principal (e.g. an automation's
  // `runAs`) must hold `notification.send`.
  sendTransactional: proc({
    docs: {
      summary: "Send a direct message to one user on all their enabled channels",
      description: "Transactional sends bypass subscriptions: the message goes straight to the named user through every enabled delivery channel that can resolve a contact for them (email, chat and so on), using their saved channel settings.",
      sideEffects: [
        "Calls each enabled delivery channel's send for that user; no in-app inbox entry is created.",
      ],
      notes: [
        "Returns `deliveredCount` and a per-channel result; a channel without a contact or configuration is reported with an error, not fatal.",
        "An unknown user returns zero delivered with a \"User not found\" result.",
      ],
      idempotent: false,
    },
    ai: {
      effect: "mutate",
      description:
        "Send a notification directly to one user through all of their enabled delivery channels. This reaches a real person immediately; use it only when asked to message a specific user.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [notificationAccess.send],
  })
    .input(
      z.object({
        userId: ResourceIdSchema.describe("User to notify"),
        notification: z.object({
          title: z.string().min(1).max(300).describe("Notification title."),
          body: z
            .string()
            .max(20_000)
            .describe("Notification body (supports markdown)"),
          importance: z
            .enum(["info", "warning", "critical"])
            .optional()
            .describe("Severity of the message; defaults to 'info'"),
          action: NotificationActionInput,
        }),
      })
    )
    .output(
      z.object({
        deliveredCount: z
          .number()
          .describe("Number of strategies that delivered successfully"),
        results: z.array(
          z.object({
            strategyId: ResourceIdSchema,
            success: z.boolean(),
            error: z.string().optional(),
          })
        ),
      })
    ),

  // ==========================================================================
  // DELIVERY STRATEGY ADMIN ENDPOINTS (userType: "user" with admin access)
  // ==========================================================================

  // Get all registered delivery strategies with current config
  getDeliveryStrategies: proc({
    ai: {
      effect: "read",
      description:
        "List the notification delivery strategies (email, Slack, Teams and so on) with their enabled state and redacted configuration. Use this to find strategy ids for {{tool:notification.updateDeliveryStrategy}}.",
    },
    operationType: "query",
    userType: "user",
    access: [notificationAccess.admin],
  }).output(
    z.array(
      z.object({
        qualifiedId: ResourceIdSchema,
        displayName: z.string(),
        description: z.string().optional(),
        icon: z.string().optional(),
        ownerPluginId: ResourceIdSchema,
        contactResolution: z.object({
          type: z.enum([
            "auth-email",
            "auth-provider",
            "user-config",
            "oauth-link",
            "custom",
          ]),
          provider: z.string().optional(),
          field: z.string().optional(),
        }),
        requiresUserConfig: z.boolean(),
        requiresOAuthLink: z.boolean(),
        configSchema: z.record(z.string(), z.unknown()),
        userConfigSchema: z.record(z.string(), z.unknown()).optional(),
        layoutConfigSchema: z.record(z.string(), z.unknown()).optional(),
        enabled: z.boolean(),
        config: z.record(z.string(), z.unknown()).optional(),
        layoutConfig: z.record(z.string(), z.unknown()).optional(),
        adminInstructions: z.string().optional(),
      })
    )
  ),

  // Update strategy enabled state and config
  updateDeliveryStrategy: proc({
    ai: {
      effect: "mutate",
      description:
        "Enable or disable a delivery strategy and update its configuration. Find strategy ids with {{tool:notification.getDeliveryStrategies}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [notificationAccess.admin],
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        strategyId: ResourceIdSchema
          .describe("Qualified strategy id, from notification.getDeliveryStrategies."),
        enabled: z.boolean().describe("Whether the strategy is active."),
        config: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("Strategy configuration, shaped by its config schema."),
        layoutConfig: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("Message layout configuration."),
      })
    )
    .output(z.void()),

  // ==========================================================================
  // USER DELIVERY PREFERENCE ENDPOINTS (userType: "user")
  // ==========================================================================

  // Get available delivery channels for current user
  getUserDeliveryChannels: proc({
    ai: {
      effect: "read",
      description:
        "List the delivery channels available to the current user with whether each is enabled and configured.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(
    z.array(
      z.object({
        strategyId: ResourceIdSchema,
        displayName: z.string(),
        description: z.string().optional(),
        icon: z.string().optional(),
        contactResolution: z.object({
          type: z.enum([
            "auth-email",
            "auth-provider",
            "user-config",
            "oauth-link",
          ]),
        }),
        enabled: z.boolean(),
        isConfigured: z.boolean(),
        linkedAt: z.coerce.date().optional(),
        userConfigSchema: z.record(z.string(), z.unknown()).optional(),
        userConfig: z.record(z.string(), z.unknown()).optional(),
        userInstructions: z.string().optional(),
      })
    )
  ),

  // Update user's preference for a delivery channel
  setUserDeliveryPreference: proc({
    ai: {
      effect: "mutate",
      description:
        "Enable or disable a delivery channel for the current user and optionally set the channel's per-user settings. Find strategy ids with {{tool:notification.getUserDeliveryChannels}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        strategyId: ResourceIdSchema
          .describe("Delivery strategy id, from notification.getUserDeliveryChannels."),
        enabled: z.boolean().describe("Whether the channel is active for the user."),
        userConfig: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("Per-user channel settings."),
      })
    )
    .output(z.void()),

  // Get OAuth link URL for a strategy (starts OAuth flow)
  getDeliveryOAuthUrl: proc({
    docs: {
      summary: "Get the OAuth URL to link a delivery channel for the caller",
      description: "Returns an authorization URL the user must open in a browser to link a channel such as a chat account. It cannot be completed by an agent.",
      idempotent: false,
    },
    ai: {
      exclude:
        "Returns an OAuth authorization URL that the user must open in a browser to link a channel; it is credential-bearing plumbing that an agent cannot complete.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        strategyId: ResourceIdSchema.describe("Delivery strategy id."),
        returnUrl: z.string().max(2000).optional().describe("Where to return after linking."),
      })
    )
    .output(z.object({ authUrl: z.string() })),

  // Unlink OAuth-connected delivery channel
  unlinkDeliveryChannel: proc({
    ai: {
      effect: "destructive",
      description:
        "Unlink an OAuth-connected delivery channel for the current user. The user has to re-link it through the browser to receive notifications there again. Find strategy ids with {{tool:notification.getUserDeliveryChannels}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        strategyId: ResourceIdSchema.describe("Delivery strategy id."),
      }),
    )
    .output(z.void()),

  // ==========================================================================
  // DELIVERY SCHEDULE: QUIET HOURS AND DIGESTS (userType: "user")
  // ==========================================================================

  getMyDeliverySchedule: proc({
    ai: {
      effect: "read",
      description:
        "Get the current user's quiet hours (window, time zone, critical bypass) and, per delivery channel, whether it delivers instantly or as an hourly or daily digest, plus how many notifications are held right now. Use this before changing the schedule.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(DeliveryScheduleSchema),

  setMyDeliverySchedule: proc({
    ai: {
      effect: "mutate",
      description:
        "Change the current user's quiet hours and/or the delivery mode of channels. During quiet hours non-critical notifications on external channels are held and delivered as one digest when the window ends; hourly and daily channels collect notifications into one digest. Critical notifications bypass both when criticalBypass is on. Send only what changes; read the current state first with {{tool:notification.getMyDeliverySchedule}} and find channel ids with {{tool:notification.getUserDeliveryChannels}}. Changing the schedule releases anything held right away.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        quietHours: QuietHoursSchema.optional().describe(
          "The full quiet-hours block; omit to leave it unchanged.",
        ),
        channels: z
          .array(ChannelScheduleSchema)
          .max(100)
          .optional()
          .describe("Channels to change; channels not listed stay as they are."),
      }),
    )
    .output(DeliveryScheduleSchema),

  // ==========================================================================
  // LINKED CHAT ACCOUNTS (identity behind interactive buttons)
  // ==========================================================================

  listMyChatAccounts: proc({
    ai: {
      effect: "read",
      description:
        "List the chat accounts (Slack, Discord, Telegram) the current user linked to Checkstack so the Acknowledge button on notifications acts as them.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(z.array(LinkedChatAccountSchema)),

  unlinkMyChatAccount: proc({
    ai: {
      effect: "destructive",
      description:
        "Unlink one of the current user's chat accounts; its Acknowledge button clicks stop working until it is linked again. Find the account with {{tool:notification.listMyChatAccounts}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        strategyId: ResourceIdSchema.describe("Delivery strategy id of the chat account."),
        externalUserId: z.string().min(1).max(200).describe("The chat platform's user id."),
      }),
    )
    .output(z.void()),

  getChatLinkRequest: proc({
    docs: {
      summary: "Look up a pending chat-account link request from its link URL",
      description: "The signed-in person opens a link produced by a chat click; this reads what is being linked so they can confirm it.",
    },
    ai: {
      exclude:
        "Part of linking a chat account from a link someone else's chat click produced; the signed-in person must confirm it themselves in the browser.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  })
    .input(z.object({ id: ResourceIdSchema.describe("Link request id from the link URL.") }))
    .output(ChatLinkRequestSchema.nullable()),

  confirmChatLink: proc({
    docs: {
      summary: "Bind a chat account to the signed-in user from a link request",
      sideEffects: [
        "Links the chat identity to the caller so notifications and chat commands reach them.",
      ],
      notes: [
        "Returns `expired` or `linked-to-other-user` instead of linking when the request cannot be used.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Binding a chat account to the signed-in user is an identity decision the person must make themselves in the browser; an agent must never confirm a link it was handed.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(z.object({ id: ResourceIdSchema.describe("Link request id from the link URL.") }))
    .output(
      z.object({
        status: z.enum(["linked", "expired", "linked-to-other-user"]),
      }),
    ),

  // Send a test notification to the current user via a specific strategy
  sendTestNotification: proc({
    docs: {
      summary: "Send a test message through one of the caller's own delivery channels",
      sideEffects: [
        "Delivers a sample notification to the caller through the chosen channel.",
      ],
      notes: [
        "Failures are returned as `success: false` with an error text rather than thrown.",
      ],
      idempotent: false,
    },
    ai: {
      effect: "mutate",
      description:
        "Send a test notification to the current user through one delivery strategy to check that the channel works. Find strategy ids with {{tool:notification.getUserDeliveryChannels}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        strategyId: ResourceIdSchema.describe("Delivery strategy id."),
      }),
    )
    .output(
      z.object({
        success: z.boolean(),
        error: z.string().optional(),
      })
    ),
};

// Export contract type
export type NotificationContract = typeof notificationContract;

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(NotificationApi);
export const NotificationApi = createClientDefinition(
  notificationContract,
  pluginMetadata
);
