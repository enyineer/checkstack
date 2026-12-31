import { notificationStrategyRegistry } from "./config-registry";
import { z } from "zod";
import { notificationAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { retentionSettings } from "./retention-settings";
import {
  createClientDefinition,
  PaginatedResult,
  proc,
  ResourceIdSchema,
  registryConfig,
  pluginIconSchema,
} from "@checkstack/common";
import {
  NotificationSchema,
  NotificationThreadSchema,
  ListNotificationsInputSchema,
  NotificationSubjectSchema,
  DeliveryAttemptSchema,
  ListDeliveryAttemptsInputSchema,
  DeliveryScheduleSchema,
  TimeZoneSchema,
  ChannelScheduleSchema,
  QuietHoursSchema,
  LinkedChatAccountSchema,
  ChatLinkRequestSchema,
  ClaimChatLinkResultSchema,
  ConfirmChatLinkResultSchema,
} from "./schemas";
import { ChannelFilterSchema, NotificationStageSchema } from "./channel-filter";
import {
  AlertTypeRecordSchema,
  AlertTypeSummarySchema,
  FollowRefSchema,
  FollowSettingSchema,
  FollowStateSchema,
  FollowStateItemSchema,
  FollowSubjectSchema,
  MyFollowSchema,
} from "./follows";
import { teamChannelProcedures } from "./team-channels";
import { identityProcedures } from "./identity";
import { NotificationDetailsSchema } from "./notification-times";

// Shared input fragments for the notify* procedures.
const NotificationActionInput = z
  .object({
    label: z.string().min(1).max(100).describe("Text of the action button."),
    url: z.string().min(1).max(2000).describe("Link the action button opens."),
  })
  .optional();
const NotificationReferencesInput = z
  .array(
    z.object({
      kind: z
        .string()
        .min(1)
        .max(100)
        .describe("Plugin-namespaced record kind, e.g. problems.problem."),
      id: ResourceIdSchema.describe("The record's id."),
    }),
  )
  .max(20)
  .optional()
  .describe(
    "Records the message is about, for a channel that looks things up (the phone call assistant reads about a `problems.problem`). Never shown to anybody; affected entities people should see go in subjects.",
  );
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
/** How a direct message treats a person's channel settings. */
export const TransactionalDeliverySchema = z.enum(["direct", "scheduled", "account"]);
export type TransactionalDelivery = z.infer<typeof TransactionalDeliverySchema>;

const NotificationDetailsInput = NotificationDetailsSchema.optional().describe(
  "Times the notification tells about, as data. The inbox writes them in the reader's own time zone, other channels in the recipient's saved zone. Never write a formatted time into the body.",
);
const NotificationSubjectsInput = z
  .array(NotificationSubjectSchema)
  .min(1)
  .max(500)
  .describe(
    "Affected entities. Required so every dispatched notification can be cross-referenced with the resources it is about. Renders as chips in-app and as native rich elements per strategy.",
  );

// ─── Target contract types ───────────────────────────────

const NotificationTargetRecordSchema = z.object({
  targetTypeId: ResourceIdSchema,
  ownerPlugin: z.string().max(200),
  resourceKind: z.string().max(200),
  parentTargetTypeId: ResourceIdSchema.optional(),
});

const NotificationResourceSchema = z.object({
  resourceKey: z.string().max(500),
  displayLabel: z.string().max(500),
});

// Notification RPC Contract
/**
 * How a channel finds a person's contact, as the settings UI needs to know it.
 * `custom` is the channel's own resolution (it supplies a settings form when it
 * needs input, so the UI treats it like `user-config` when a user-config schema
 * is present).
 */
const ContactResolutionTypeSchema = z.enum([
  "auth-email",
  "user-config",
  "oauth-link",
  "identity",
  "custom",
]);

export const notificationContract = {
  // ==========================================================================
  // USER NOTIFICATION ENDPOINTS (userType: "user")
  // ==========================================================================

  // Get current user's notifications (paginated)
  getNotifications: proc({
    ai: {
      label: "Get notifications",
      effect: "read",
      description:
        "List the current user's in-app notifications, newest first, with optional unread-only filtering and paging. Use this to see what the user has been notified about.",
    },
    userType: "user",
    access: [],
  })
    .input(ListNotificationsInputSchema)
    .output(PaginatedResult(NotificationSchema)),

  // Get the current user's inbox as collapsed threads (paginated by thread)
  getNotificationThreads: proc({
    ai: {
      label: "Get notification threads",
      effect: "read",
      description:
        "List the current user's in-app notification inbox as collapsed threads (related updates such as one incident's timeline grouped together), newest thread first, with the update count and unread count of each thread. Prefer this over {{tool:notification.getNotifications}} to see what needs attention.",
    },
    userType: "user",
    access: [],
  })
    .input(ListNotificationsInputSchema)
    .output(PaginatedResult(NotificationThreadSchema)),

  // Get unread count for badge
  getUnreadCount: proc({
    ai: {
      label: "Get unread count",
      effect: "read",
      description:
        "Get how many unread in-app notifications the current user has.",
    },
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
      label: "Mark notification as read",
      effect: "mutate",
      names: {
        id: { noun: "notification", read: { procedure: "getNotifications", paging: "offset", input: { limit: 100 }, items: "items", label: "{current.title}" } },
      },
      description:
        "Mark one notification as read, or all of the current user's notifications when no id is given. Find ids with {{tool:notification.getNotifications}}.",
    },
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
      label: "Delete notification",
      effect: "destructive",
      names: {
        id: { noun: "notification", read: { procedure: "getNotifications", paging: "offset", input: { limit: 100 }, items: "items", label: "{current.title}" } },
      },
      description:
        "Delete one of the current user's notifications. Find the id with {{tool:notification.getNotifications}}.",
    },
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
      label: "Delete notification thread",
      effect: "destructive",
      description:
        "Delete every notification of one inbox thread of the current user. Find the thread key with {{tool:notification.getNotificationThreads}}.",
    },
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
  // FOLLOWS (what each user hears about)
  // ==========================================================================

  listAlertTypes: proc({
    ai: {
      label: "List alert types",
      effect: "read",
      description:
        "List the kinds of notifications (alert types) users can follow, such as incidents, maintenance or health status, and the resource types each can be followed on.",
    },
    userType: "authenticated",
    access: [],
  }).output(z.array(AlertTypeSummarySchema)),

  getFollowStates: proc({
    ai: {
      label: "Get follow states",
      effect: "read",
      description:
        "Check what the current user hears about each of a list of resources (systems, groups, incidents, satellites, or everything): their own follow or mute, and per alert type whether it is followed, muted or off, and through which parent (for example a followed group).",
    },
    userType: "user",
    access: [],
  })
    .route({ method: "POST" })
    .input(
      z.object({
        items: z
          .array(FollowStateItemSchema)
          .max(500)
          .describe("Resources to check. Use targetTypeId notification.everything with resourceKey all for the whole instance."),
      }),
    )
    .output(z.array(FollowStateSchema)),

  setFollow: proc({
    docs: {
      summary: "Follow or mute a resource for the caller",
      description:
        "Stores the caller's follow (or mute) on one resource, replacing any earlier one. A follow on a parent covers its children (a group covers its systems, a system covers its incidents); a mute on a child stops that coverage.",
      sideEffects: ["Stores the setting; the next notification about the resource uses it."],
      errors: [
        { code: "NOT_FOUND", when: "The caller cannot read the resource." },
        { code: "BAD_REQUEST", when: "An alert type is unknown or cannot be followed on this resource type." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Set follow",
      effect: "mutate",
      description:
        "Follow or mute a resource (a system, group, incident, satellite, or everything) for the current user, optionally only some alert types, only some environments (setting.environmentIds; other environments are then not covered by this follow, which is not a mute) and only from a minimum importance. Find alert types with {{tool:notification.listAlertTypes}}.",
    },
    userType: "user",
    access: [],
    accessNote: {
      summary:
        "handler-enforced: following a resource the caller cannot READ is answered " +
        "as NOT_FOUND. Delivery re-checks read access, so a follower who loses " +
        "access stops receiving notifications.",
    },
  })
    .input(
      FollowRefSchema.extend({
        setting: FollowSettingSchema,
        label: z
          .string()
          .max(200)
          .optional()
          .describe("Name shown in your follow list when the resource has no registered name."),
      }),
    )
    .output(z.void()),

  unfollow: proc({
    docs: {
      summary: "Remove the caller's follow or mute on a resource",
      sideEffects: ["Deletes the setting; coverage from parents applies again."],
      idempotent: true,
    },
    ai: {
      label: "Unfollow",
      effect: "mutate",
      description:
        "Remove the current user's own follow or mute on a resource. Follows on its parents (for example its group) still apply. Find follows with {{tool:notification.listMyFollows}}.",
    },
    userType: "user",
    access: [],
  })
    .input(FollowRefSchema)
    .output(z.void()),

  listMyFollows: proc({
    ai: {
      label: "List my follows",
      effect: "read",
      description:
        "List everything the current user follows or has muted, with the alert types and minimum importance of each.",
    },
    userType: "user",
    access: [],
  }).output(z.array(MyFollowSchema)),

  // ==========================================================================
  // ADMIN SETTINGS ENDPOINTS (userType: "user" with admin access)
  // ==========================================================================

  // The retention get / update procedures come from `retentionSettings`.
  ...retentionSettings.procedures,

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
   * One row per send: a retryable failure is followed by up to three more
   * sends (`delivery-retry.ts` in notification-backend), each with its own row.
   */
  getDeliveryAttempts: proc({
    ai: {
      label: "Get deliveries",
      effect: "read",
      description:
        "List per-channel delivery attempts (email, chat, webhook and so on) with their success or failure outcome, newest first. Use this to find out why a notification did not arrive; optionally scope to one notification id. A `success` with an `errorMessage` was not delivered: nothing was sent because it was no longer needed, for example a phone call about an alert somebody already acknowledged, and the message says why.",
    },
    userType: "user",
    access: [notificationAccess.admin],
  })
    .input(ListDeliveryAttemptsInputSchema)
    .output(
      PaginatedResult(DeliveryAttemptSchema).extend({
        /**
         * Exact per-outcome counts across ALL pages for the same filters.
         * `success` includes what was no longer needed and never sent.
         */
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
      description: "Called by a plugin at startup, for example catalog registering systems and groups as targets. Alert types and resources attach to a target type.",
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
      label: "List notification targets",
      effect: "read",
      description:
        "List the registered notification target types (the kinds of resources notifications can be about, such as systems).",
    },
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
        "Stores the resource so people can follow it by name.",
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
        "Stores the resources so people can follow them by name.",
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
        resources: z.array(NotificationResourceSchema).max(1000),
      }),
    )
    .output(z.object({ upserted: z.number() })),

  /**
   * Remove a resource — notification-backend deletes every group derived
   * from it across every registered spec whose target matches.
   */
  removeNotificationResource: proc({
    docs: {
      summary: "Remove a notifiable resource and everyone's follows of it (service only)",
      description: "Called by the owning plugin when a resource is deleted.",
      sideEffects: [
        "Deletes the resource, its parent edges and every follow or mute of it.",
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
    .output(z.object({ removedFollows: z.number() })),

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
      summary: "Set a resource's parent edges, so following a parent covers it (service only)",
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
        parents: z
          .array(
            z.object({
              parentTargetTypeId: ResourceIdSchema,
              parentResourceKey: ResourceIdSchema,
            }),
          )
          .max(100),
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
      label: "List what can be followed",
      effect: "read",
      description:
        "List the known resources of one notification target type with their keys and labels. Find target type ids with {{tool:notification.listNotificationTargets}}.",
    },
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

  registerAlertType: proc({
    docs: {
      summary: "Register a followable alert type (service only)",
      description: "Called at startup for each kind of notification a plugin sends. Normally done for you by the notification follow extension point.",
      sideEffects: [
        "Stores or updates the alert type; the first time, turns subscribers of the old subscription specs it replaces into followers.",
      ],
      idempotent: true,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(AlertTypeRecordSchema)
    .output(z.object({ success: z.boolean() })),

  notifyFollowers: proc({
    docs: {
      summary: "Notify everyone who follows what a notification is about",
      description: "Dispatches one notification of an alert type about one or more resources. Reaches users who follow a resource, any of its parents (stored edges, or the `parents` given with it) or everything, unless a nearer mute or importance floor stops it, limited to users who can read the resource. Find alert types with `notification.listAlertTypes`.",
      sideEffects: [
        "Stores an in-app notification for each recipient, invalidates their notification caches and sends a realtime signal to their open clients.",
        "Delivers through each enabled external channel (email, chat) according to the recipient's own delivery preferences and schedule.",
        "Also dispatches to the registered audience sinks (readers without an account), unless `externalBody` is null. With an `idempotencyKey`, a sink that fails makes the call throw after the in-app deliveries, so a retry with the same key reaches only the sinks that did not deliver.",
      ],
      notes: [
        "Returns `notifiedCount`; zero recipients is a success.",
        "An empty `about` reaches only followers of everything (for instance-wide digests).",
        "A service caller may dispatch only alert types owned by its own plugin.",
        "A non-service caller (for example an automation running as a service account) needs the notification send access rule.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "The alert type is not registered." },
        {
          code: "INTERNAL_SERVER_ERROR",
          when: "An external-audience sink failed. The in-app and channel deliveries already happened; retry with the same idempotencyKey to reach the remaining sinks.",
        },
      ],
      idempotent: false,
    },
    ai: {
      label: "Notify followers",
      effect: "mutate",
      names: {
        "subjects.id": { resourceFrom: "kind" },
        "about.resourceId": { resourceFrom: "targetTypeId" },
        "about.parents.resourceId": { resourceFrom: "targetTypeId" },
      },
      description:
        "Send a notification of an alert type about one or more resources to everyone who follows them. This notifies real people through their enabled channels. Find alert types with {{tool:notification.listAlertTypes}}.",
    },
    userType: "authenticated",
    access: [notificationAccess.send],
  })
    .input(
      z.object({
        alertTypeId: ResourceIdSchema
          .describe("Alert type id, from notification.listAlertTypes."),
        about: z
          .array(FollowSubjectSchema)
          .max(1000)
          .describe("The resources the notification is about."),
        excludeUserIds: z.array(ResourceIdSchema)
          .max(10_000)
          .optional()
          .describe("Users who must not receive the notification."),
        title: z.string().min(1).max(300).describe("Notification title."),
        body: z
          .string()
          .max(20_000)
          .describe("Notification body (supports markdown)"),
        externalBody: z
          .string()
          .max(20_000)
          .nullable()
          .optional()
          .describe(
            "The body for readers without an account (the email subscribers of a public status page). Omit to send them the same body; null to tell them nothing. Set it when the body or the record is not public.",
          ),
        details: NotificationDetailsInput,
        importance: z
          .enum(["info", "warning", "critical"])
          .optional()
          .describe("Severity of the message; defaults to 'info'."),
        stage: NotificationStageSchema.optional().describe(
          "opened, update or over. Set over on every message that says something ended (a recovery, a resolved incident), so channels that do not want those leave it out. Omit when the message is about neither; a resolve thread event counts as over.",
        ),
        action: NotificationActionInput,
        collapseKey: NotificationCollapseKeyInput,
        subjects: NotificationSubjectsInput,
        references: NotificationReferencesInput,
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
            "Catalog environment id this notification is about, when it is " +
              "tied to one (a per-environment health transition, a problem in " +
              "one environment). Follows narrowed to some environments cover " +
              "only those (and, unless the follower turned it off, " +
              "notifications not tied to an environment); a group-scoped " +
              "audience sink (status page) drops a change in an environment " +
              "the page does not publish. Omit when the notification is not " +
              "tied to an environment (incidents, maintenance, env-less problems).",
          ),
        idempotencyKey: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe(
            "Dedupe key for retries (e.g. problem:<id>:<seq>). A recipient who already received a notification with this key gets nothing again, in-app or external.",
          ),
        defaultFollowerUserIds: z
          .array(ResourceIdSchema)
          .max(1000)
          .optional()
          .describe(
            "Users who receive the notification even without a follow (the admins of a platform problem). A mute or narrower setting of theirs still applies; read access is still checked.",
          ),
      }),
    )
    .output(z.object({ notifiedCount: z.number() })),

  // Notify an explicit list of users (a page: the on-call people of a system).
  // SECURITY: `userType: "service"`, the caller chooses the recipients and may
  // mark the message `urgency: "page"`, which bypasses quiet hours and digests.
  // Never expose it to end users.
  notifyUsers: proc({
    docs: {
      summary: "Notify named users, optionally as a page (service only)",
      description: "Sends one notification to each named user: an in-app entry plus every enabled external channel. With `urgency: \"page\"` the message is critical, bypasses quiet hours and digests and is delivered before the call returns, with the per-channel results.",
      sideEffects: [
        "Stores an in-app notification for each recipient and signals their open clients.",
        "Delivers through each enabled external channel (chat, email, phone call).",
      ],
      notes: [
        "Recipients are chosen by the trusted caller; follows, mutes and read access are not consulted. Unknown users are skipped.",
        "`idempotencyKey` is required: a recipient who already received a notification with this key gets nothing again. A repeated call finishes what an interrupted one left open and returns the same notifications.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userIds: z.array(ResourceIdSchema).min(1).max(200).describe("Recipients."),
        title: z.string().min(1).max(300),
        body: z.string().max(20_000).describe("Notification body (supports markdown)"),
        details: NotificationDetailsInput,
        importance: z
          .enum(["info", "warning", "critical"])
          .optional()
          .describe("Defaults to critical for a page, info otherwise. A page is always critical."),
        urgency: z
          .enum(["normal", "page"])
          .default("normal")
          .describe("`page` bypasses quiet hours, digests, critical-bypass settings and channel filters and is delivered before the call returns."),
        onCall: z
          .boolean()
          .optional()
          .describe("Set it on a normal message about an on-call alert, such as one nobody answered: channels that only take on-call alerts receive it, and quiet hours still apply. A page counts as one anyway."),
        stage: NotificationStageSchema.optional().describe(
          "opened, update or over, as in notifyFollowers. A page is delivered whatever it says.",
        ),
        action: NotificationActionInput,
        subjects: NotificationSubjectsInput,
        references: NotificationReferencesInput,
        fields: NotificationFieldsInput,
        collapseKey: NotificationCollapseKeyInput,
        idempotencyKey: z
          .string()
          .min(1)
          .max(300)
          .describe("Dedupe key per recipient (e.g. oncall.page:<pageId>:0:1)."),
        notificationIds: z
          .record(ResourceIdSchema, z.uuid())
          .optional()
          .describe(
            "The notification id each user gets, by user id. For a caller that must know the ids before the message is delivered, because an answer can arrive earlier. A user without one gets a generated id.",
          ),
        acknowledge: z
          .object({
            actionId: z.string().min(1).max(100),
            params: z.record(z.string(), z.unknown()),
          })
          .optional()
          .describe("Acknowledge button / key press action, as in notifyFollowers."),
        callFlowId: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe("Opaque call flow id the voice channel plays for this message."),
        teamId: ResourceIdSchema.optional().describe(
          "The team responsible for what the message is about. The voice channel uses that team's default call flow when callFlowId names none.",
        ),
        timeZone: TimeZoneSchema.optional().describe(
          "The IANA time zone the message's subject lives in (an on-call schedule's). The phone call assistant tells local times in it to a recipient who saved no zone of their own.",
        ),
      }),
    )
    .output(
      z.object({
        notified: z.array(
          z.object({
            userId: ResourceIdSchema,
            notificationId: ResourceIdSchema,
            deliveries: z.array(
              z.object({
                strategyQualifiedId: z.string().max(200),
                strategyLabel: z.string().max(200),
                success: z.boolean(),
                error: z.string().max(2000).optional(),
                pending: z
                  .boolean()
                  .optional()
                  .describe(
                    "The outcome is not known yet: the channel took the message and reports later, or (with `success: false`) the message is still being sent.",
                  ),
              }),
            ),
          }),
        ),
      }),
    ),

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
  getSavedTimeZone: proc({
    docs: {
      summary: "Get the time zone a person saved (service only)",
      description:
        "The IANA time zone a person saved with their delivery schedule, or null when they saved none. Used to tell local times on a phone call.",
      idempotent: true,
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ userId: ResourceIdSchema.describe("The person.") }))
    .output(z.object({ timeZone: TimeZoneSchema.nullable() })),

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
        to: z.string().email().max(320).describe("Raw recipient email address"),
        subject: z.string().min(1).max(300),
        body: z.string().max(100_000).describe("Email body (supports markdown)"),
        unsubscribeUrl: z
          .string()
          .max(2000)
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

  // Who could not be paged outside the app. SECURITY: `userType: "service"`,
  // the answer says something about people the caller names.
  listUsersWithoutAlertChannel: proc({
    docs: {
      summary: "Of these users, the ones no channel outside the app can reach (service only)",
      description: "A user counts as reachable when at least one enabled and configured delivery channel has a contact for them and they did not switch it off. The in-app inbox does not count.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(
      z.object({
        userIds: z.array(ResourceIdSchema).max(1000).describe("Users to check."),
      }),
    )
    .output(z.object({ userIds: z.array(ResourceIdSchema) })),

  // Send a direct message through the channels the person has turned on.
  // userType "authenticated" + access gate: trusted services bypass checks
  // (short-circuit), while a service-account principal (e.g. an automation's
  // `runAs`) must hold `notification.send`.
  sendTransactional: proc({
    docs: {
      summary: "Send a direct message to one user on all their enabled channels",
      description: "Transactional sends bypass subscriptions: the message goes straight to the named user through every delivery channel they have turned on that can resolve a contact for them (email, chat and so on), using their saved channel settings.",
      sideEffects: [
        "Calls each enabled delivery channel's send for that user; no in-app inbox entry is created.",
      ],
      notes: [
        "Returns `deliveredCount` and a per-channel result; a channel that is switched off by the person, has no contact or has no configuration is reported with an error, not fatal.",
        "`delivery: \"scheduled\"` also keeps to the person's quiet hours and digests; a message that waits is reported with `held`.",
        "An unknown user returns zero delivered with a \"User not found\" result.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Send transactional notification",
      effect: "mutate",
      description:
        "Send a notification directly to one user through all of their enabled delivery channels. This reaches a real person immediately; use it only when asked to message a specific user.",
    },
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
        delivery: TransactionalDeliverySchema.optional().describe(
          "`direct` (default): now, on every channel the person has turned on. `scheduled`: the same channels, held during their quiet hours and for their digests. `account`: Checkstack's own account mail, to the account email and the channels the person confirmed as theirs.",
        ),
      })
    )
    .output(
      z.object({
        deliveredCount: z
          .number()
          .describe("Number of strategies that delivered or hold the message"),
        results: z.array(
          z.object({
            strategyId: ResourceIdSchema,
            success: z.boolean(),
            held: z
              .boolean()
              .optional()
              .describe("The message waits for quiet hours to end or for the person's digest"),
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
      label: "Get delivery channels",
      effect: "read",
      description:
        "List the notification delivery strategies (email, Slack, Teams and so on) with their enabled state and redacted configuration. Use this to find strategy ids for {{tool:notification.updateDeliveryStrategy}}.",
    },
    userType: "user",
    access: [notificationAccess.admin],
  }).output(
    z.array(
      z.object({
        qualifiedId: ResourceIdSchema,
        displayName: z.string(),
        description: z.string().optional(),
        icon: pluginIconSchema.optional(),
        ownerPluginId: ResourceIdSchema,
        contactResolution: z.object({
          type: ContactResolutionTypeSchema,
          field: z.string().optional(),
        }),
        requiresUserConfig: z.boolean(),
        requiresOAuthLink: z.boolean(),
        configSchema: z.record(z.string(), z.unknown()),
        userConfigSchema: z.record(z.string(), z.unknown()).optional(),
        layoutConfigSchema: z.record(z.string(), z.unknown()).optional(),
        enabled: z.boolean(),
        /** Whether the channel has every setting it needs to deliver. */
        configured: z.boolean(),
        /** What its last deliveries say: `unknown` when nothing was sent lately. */
        delivery: z.discriminatedUnion("state", [
          z.object({ state: z.enum(["unknown", "working"]) }),
          z.object({ state: z.literal("failing"), reason: z.string() }),
        ]),
        config: z.record(z.string(), z.unknown()).optional(),
        /** The secret fields of `config` that hold a stored value (an edit form says "stored" only for these). */
        storedSecretFields: z.array(z.string()),
        layoutConfig: z.record(z.string(), z.unknown()).optional(),
        adminInstructions: z.string().optional(),
        /** The address the service sends button clicks to, for channels with an Acknowledge button. */
        interactionsUrl: z.string().optional(),
      })
    )
  ),

  // Update strategy enabled state and config
  updateDeliveryStrategy: proc({
    ai: {
      label: "Update delivery channel",
      effect: "mutate",
      description:
        "Enable or disable a delivery strategy and update its configuration. Find strategy ids with {{tool:notification.getDeliveryStrategies}}.",
    },
    userType: "user",
    access: [notificationAccess.admin],
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        strategyId: ResourceIdSchema
          .describe("Qualified strategy id, from notification.getDeliveryStrategies."),
        enabled: z.boolean().describe("Whether the strategy is active."),
        config: registryConfig({
          registry: notificationStrategyRegistry,
          typeField: "strategyId",
          secretsKept: true,
        })
          .optional()
          .describe("Strategy configuration, shaped by its config schema."),
        layoutConfig: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("Message layout configuration."),
      })
    )
    .output(z.void()),

  // Test a DRAFT delivery strategy config by delivering to the caller
  testDeliveryStrategy: proc({
    docs: {
      summary: "Send a test message to the caller through a delivery strategy, using a draft configuration",
      sideEffects: [
        "Delivers a sample notification to the caller's own address on the channel. Nothing is saved.",
      ],
      notes: [
        "A blank secret in `config` keeps its stored value. Failures are returned as `ok: false` with a message, never thrown.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Test delivery channel",
      effect: "mutate",
      description:
        "Check a delivery strategy's settings before saving them: validates the draft config and sends a test message to the current user's own address on that channel. Find strategy ids with {{tool:notification.getDeliveryStrategies}}. Omit config to test the saved settings.",
    },
    userType: "user",
    access: [notificationAccess.admin],
  })
    .route({ method: "POST" })
    .input(
      z.object({
        strategyId: ResourceIdSchema.describe(
          "Qualified strategy id, from notification.getDeliveryStrategies.",
        ),
        config: registryConfig({
          registry: notificationStrategyRegistry,
          typeField: "strategyId",
          secretsKept: true,
        })
          .optional()
          .describe(
            "Draft strategy configuration to test. Omit to test the saved one.",
          ),
      }),
    )
    .output(
      z.object({
        ok: z.boolean(),
        message: z.string(),
        details: z.string().optional(),
        durationMs: z.number().nonnegative().optional(),
      }),
    ),

  // ==========================================================================
  // USER DELIVERY PREFERENCE ENDPOINTS (userType: "user")
  // ==========================================================================

  // Get available delivery channels for current user
  getUserDeliveryChannels: proc({
    ai: {
      label: "Get user delivery channels",
      effect: "read",
      description:
        "List the delivery channels available to the current user with whether each is enabled and configured.",
    },
    userType: "user",
    access: [],
  }).output(
    z.array(
      z.object({
        strategyId: ResourceIdSchema,
        displayName: z.string(),
        description: z.string().optional(),
        icon: pluginIconSchema.optional(),
        contactResolution: z.object({ type: ContactResolutionTypeSchema }),
        enabled: z.boolean(),
        isConfigured: z.boolean(),
        linkedAt: z.coerce.date().optional(),
        userConfigSchema: z.record(z.string(), z.unknown()).optional(),
        /** The caller's settings without their secrets. */
        userConfig: z.record(z.string(), z.unknown()).optional(),
        /** The secrets of `userConfig` that hold a stored value (dotted paths). */
        storedUserSecretFields: z.array(z.string()),
        userInstructions: z.string().optional(),
        /** What this channel receives now: the person's choice, else the channel's default. */
        filter: ChannelFilterSchema,
        /** What the channel receives while the person has not chosen. */
        defaultFilter: ChannelFilterSchema,
      })
    )
  ),

  // Update user's preference for a delivery channel
  setUserDeliveryPreference: proc({
    ai: {
      label: "Set user delivery preference",
      effect: "mutate",
      description:
        "Enable or disable a delivery channel for the current user, optionally set the channel's per-user settings, and choose what the channel receives (on-call alerts only, or also what they follow). Find strategy ids and the current choice with {{tool:notification.getUserDeliveryChannels}}.",
    },
    userType: "user",
    interactiveOnly: true,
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
          .describe("Per-user channel settings. Leave out to keep them; a secret left out or blank keeps its stored value."),
        filter: ChannelFilterSchema.nullable()
          .optional()
          .describe(
            "What the channel receives. Leave out to keep the stored choice; null goes back to the channel's default. On-call alerts always come through.",
          ),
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
    interactiveOnly: true,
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
      label: "Unlink delivery channel",
      effect: "destructive",
      description:
        "Unlink an OAuth-connected delivery channel for the current user. The user has to re-link it through the browser to receive notifications there again. Find strategy ids with {{tool:notification.getUserDeliveryChannels}}.",
    },
    userType: "user",
    interactiveOnly: true,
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
      label: "Get my delivery schedule",
      effect: "read",
      description:
        "Get the current user's quiet hours (window, time zone, critical bypass) and, per delivery channel, whether it delivers instantly or as an hourly or daily digest, plus how many notifications are held right now. Use this before changing the schedule.",
    },
    userType: "user",
    access: [],
  }).output(DeliveryScheduleSchema),

  setMyDeliverySchedule: proc({
    ai: {
      label: "Set my delivery schedule",
      effect: "mutate",
      description:
        "Change the current user's quiet hours and/or the delivery mode of channels. During quiet hours non-critical notifications on external channels are held and delivered as one digest when the window ends; hourly and daily channels collect notifications into one digest. Critical notifications bypass both when criticalBypass is on. Send only what changes; read the current state first with {{tool:notification.getMyDeliverySchedule}} and find channel ids with {{tool:notification.getUserDeliveryChannels}}. Changing the schedule releases anything held right away.",
    },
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
      label: "List my chat accounts",
      effect: "read",
      description:
        "List the chat accounts (Slack, Discord, Telegram) the current user linked to Checkstack so the Acknowledge button on notifications acts as them.",
    },
    userType: "user",
    access: [],
  }).output(z.array(LinkedChatAccountSchema)),

  unlinkMyChatAccount: proc({
    ai: {
      label: "Unlink my chat account",
      effect: "destructive",
      description:
        "Unlink one of the current user's chat accounts; its Acknowledge button clicks stop working until it is linked again. Find the account with {{tool:notification.listMyChatAccounts}}.",
    },
    userType: "user",
    interactiveOnly: true,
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
      summary: "Look up a pending chat-account link from its link URL",
      description: "The signed-in person opens a link produced by an unlinked chat click; this reads what is being linked. For a personal button only the Checkstack user the button was sent to sees the details (anyone else gets `other-user`) and enters the code the click reply showed. For a team channel button (`clicker` set) the link carries no code: the signed-in person claims the chat account with `claimChatLink`, and the chat account's next click gets a code bound to them.",
    },
    ai: {
      exclude:
        "Part of linking a chat account from a link someone else's chat click produced; the signed-in person must confirm it themselves in the browser.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Link id from the link URL."),
        clicker: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe(
            "Chat account of a team channel click, from the link URL. A team channel button has no single recipient: the signed-in person claims the chat account first (`claimChatLink`).",
          ),
      }),
    )
    .output(ChatLinkRequestSchema),

  claimChatLink: proc({
    docs: {
      summary: "Claim the chat account of a team channel click for the signed-in user",
      description:
        "First of the two confirmations that link a chat account from a team channel button. The click reply's link carries no code; opening it signed in and claiming records that the caller says this chat account is theirs. The chat account's next click then gets a code bound to the caller, in a reply that names the caller, and only the caller can enter it (`confirmChatLink` without `clicker`). So a code can never be redeemed by a session other than the one that claimed it, and the chat account sees whom it is about to act as.",
      sideEffects: [
        "Records the claim for 15 minutes; a later claim on the same chat account replaces it.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Claiming a chat account is an identity decision the person must make themselves in the browser; an agent must never claim an account from a link it was handed.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Link id from the link URL."),
        clicker: z
          .string()
          .min(1)
          .max(300)
          .describe("Chat account of the team channel click, from the link URL."),
      }),
    )
    .output(ClaimChatLinkResultSchema),

  confirmChatLink: proc({
    docs: {
      summary: "Bind a chat account to the signed-in user with the code from the chat reply",
      sideEffects: [
        "Links the chat identity to the caller so their button clicks act as them.",
      ],
      notes: [
        "The 6-digit code was shown only to the chat account, bound to one Checkstack user: the user the button was sent to, or the user who claimed the chat account from a team channel click (`claimChatLink`). Only that user can confirm it. A team channel link (`clicker` set) carries no code and always returns `expired` here. A wrong code returns `wrong-code` with the attempts left; too many wrong codes return `locked`.",
        "Returns `expired`, `locked`, `other-user` or `linked-to-other-user` instead of linking when the link cannot be used.",
      ],
    },
    ai: {
      exclude:
        "Binding a chat account to the signed-in user is an identity decision the person must make themselves in the browser; an agent must never confirm a link it was handed.",
    },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Link id from the link URL."),
        code: z
          .string()
          .min(6)
          .max(20)
          .describe("The 6-digit code the chat reply showed; spaces are ignored."),
        clicker: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe(
            "Chat account of a team channel click, from the link URL. Such a link carries no code (claim it with `claimChatLink` instead), so this always returns `expired`.",
          ),
      }),
    )
    .output(ConfirmChatLinkResultSchema),

  // Personal channel identities (Backstage user and other proven addresses).
  ...identityProcedures,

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
      label: "Send test notification",
      effect: "mutate",
      description:
        "Send a test notification to the current user through one delivery strategy to check that the channel works. Find strategy ids with {{tool:notification.getUserDeliveryChannels}}.",
    },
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

  // ==========================================================================
  // TEAM CHANNELS (handler-enforced: team managers and notification admins)
  // ==========================================================================
  ...teamChannelProcedures,
};

// Export contract type
export type NotificationContract = typeof notificationContract;

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(NotificationApi);
export const NotificationApi = createClientDefinition({ plugin: pluginMetadata, contract: notificationContract });
