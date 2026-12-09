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
    .output(PaginatedResult(DeliveryAttemptSchema)),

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

  // Send a test notification to the current user via a specific strategy
  sendTestNotification: proc({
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
