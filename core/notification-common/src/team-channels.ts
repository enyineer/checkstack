import { z } from "zod";
import { defineAiToolRef, proc, ResourceIdSchema, pluginIconSchema } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import {
  FollowRefSchema,
  FollowSettingSchema,
  FollowStateItemSchema,
  FollowStateSchema,
  MyFollowSchema,
} from "./follows";
import { DeliveryModeSchema, QuietHoursSchema, TimeOfDaySchema } from "./schemas";

/**
 * Team channels: a team's shared destinations (a Slack channel, a mailing
 * list, a Backstage group) and what the team follows. Team managers (and
 * notification admins) configure them; every member of the team sees them
 * read-only. A destination receives nothing until a code sent there was typed
 * back, and only notifications the TEAM can read. Each channel has its own
 * schedule (instant, hourly or daily digest, quiet hours) and carries
 * Acknowledge buttons where the channel supports them.
 */

/** Hand-authored AI tools of team channels (registered by notification-backend). */
export const notificationTeamAiTools = {
  proposeTeamChannel: defineAiToolRef({
    plugin: pluginMetadata,
    id: "proposeTeamChannel",
  }),
};

/** Verification purpose of team channel codes (`coreServices.verification`). */
export const TEAM_CHANNEL_VERIFICATION_PURPOSE = "notification.team-channel";

/** Test sends (codes) per team per minute, on the shared cache. */
export const TEAM_CHANNEL_SENDS_PER_MINUTE = 5;

const TeamIdSchema = z.string().min(1).max(200).describe("The team id (list the teams you manage to find it).");

/** A strategy that can deliver to a team destination. */
export const TeamChannelStrategySchema = z.object({
  qualifiedId: ResourceIdSchema,
  displayName: z.string(),
  description: z.string().optional(),
  icon: pluginIconSchema.optional(),
  /** JSON Schema of the address a manager types. */
  addressSchema: z.record(z.string(), z.unknown()),
  /** Markdown: where to find the address (a webhook URL, a chat id). */
  instructions: z.string().optional(),
  /** Whether the strategy can list destinations itself (a picker). */
  supportsSearch: z.boolean(),
});
export type TeamChannelStrategy = z.infer<typeof TeamChannelStrategySchema>;

export const TeamDestinationOptionSchema = z.object({
  address: z.record(z.string(), z.unknown()),
  label: z.string(),
  description: z.string().optional(),
});
export type TeamDestinationOption = z.infer<typeof TeamDestinationOptionSchema>;

/** When a team channel receives its alerts: the same choices a person has per channel. */
export const TeamChannelScheduleSchema = z.object({
  mode: DeliveryModeSchema.describe(
    "instant: deliver right away. hourly / daily: collect the team's alerts and deliver one digest.",
  ),
  dailyAt: TimeOfDaySchema.describe(
    "Local time (in quietHours.timeZone) the daily digest goes out (only used when mode is daily).",
  ),
  quietHours: QuietHoursSchema.describe(
    "Hold non-critical alerts during this window and deliver them as one digest when it ends.",
  ),
});
export type TeamChannelSchedule = z.infer<typeof TeamChannelScheduleSchema>;

/** A new team channel's schedule: instant, no quiet hours. */
export const DEFAULT_TEAM_CHANNEL_SCHEDULE: TeamChannelSchedule = {
  mode: "instant",
  dailyAt: "09:00",
  quietHours: {
    enabled: false,
    timeZone: "UTC",
    start: "22:00",
    end: "07:00",
    criticalBypass: true,
  },
};

export const TeamChannelSchema = z.object({
  id: z.string(),
  teamId: z.string(),
  strategyQualifiedId: z.string(),
  /** Display name of the strategy, or the id when it is no longer installed. */
  strategyDisplayName: z.string(),
  name: z.string(),
  /** Non-secret description of the address (`#payments-alerts`). */
  destination: z.string(),
  enabled: z.boolean(),
  verified: z.boolean(),
  verifiedAt: z.date().optional(),
  lastDeliveredAt: z.date().optional(),
  lastError: z.string().optional(),
  createdAt: z.date(),
  /** False when the strategy is disabled by an admin or no longer installed. */
  strategyAvailable: z.boolean(),
  schedule: TeamChannelScheduleSchema,
  /** Alerts held for the channel's next digest. */
  pendingCount: z.number().int().min(0),
  /**
   * The stored address without its secret fields (tokens), to prefill an edit.
   * Leave a secret blank on update to keep it. Empty for a caller who may only
   * view the team's channels.
   */
  address: z.record(z.string(), z.unknown()),
  /**
   * The secret fields of the address that hold a stored value (empty for a
   * caller who may only view). An edit form says "stored" only for these.
   */
  storedAddressSecretFields: z.array(z.string()),
});
export type TeamChannel = z.infer<typeof TeamChannelSchema>;

const AddressInputSchema = z
  .record(z.string(), z.unknown())
  .describe(
    "The destination, shaped by the strategy's addressSchema of the team channel types list.",
  );

export const CreateTeamChannelInputSchema = z.object({
  teamId: TeamIdSchema,
  strategyQualifiedId: ResourceIdSchema.describe(
    "Qualified strategy id of a channel type that serves teams (list the team channel types to find it).",
  ),
  name: z.string().trim().min(1).max(100).describe("Name shown in the team's channel list, e.g. #payments-alerts."),
  address: AddressInputSchema,
});

/** Outcome of sending a verification code to a team channel. */
export const TeamChannelCodeResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("sent"),
    challengeId: z.string(),
    expiresAt: z.date(),
  }),
  z.object({ status: z.literal("rate-limited"), retryAfterMs: z.number() }),
  z.object({ status: z.literal("failed"), error: z.string() }),
]);
export type TeamChannelCodeResult = z.infer<typeof TeamChannelCodeResultSchema>;

export const ConfirmTeamChannelResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(["wrong", "expired", "locked", "not-yours", "not-found"]),
    attemptsLeft: z.number().optional(),
  }),
]);
export type ConfirmTeamChannelResult = z.infer<typeof ConfirmTeamChannelResultSchema>;

const viewAccessNote = {
  summary:
    "handler-enforced: every member of the team, its managers and holders of the " +
    "notification admin rule (notification.notification.manage) may read the team's " +
    "channels and follows (canViewTeamChannels); only managers and admins may change " +
    "them. Anyone else gets FORBIDDEN, an unknown team NOT_FOUND.",
};

const manageAccessNote = {
  summary:
    "handler-enforced: only a manager of the team or a holder of the notification " +
    "admin rule (notification.notification.manage) may read or change a team's " +
    "channels and follows (canManageTeamChannels). Anyone else gets FORBIDDEN, an " +
    "unknown team NOT_FOUND. Delivery to a team channel only includes notifications " +
    "the TEAM can read (auth.filterTeamReadable), and rule-gated kinds only while a " +
    "current team manager holds the rule.",
};

/** The team channel procedures, spread into `notificationContract`. */
export const teamChannelProcedures = {
  getTeamChannelAccess: proc({
    ai: {
      label: "Get team channel access",
      effect: "read",
      description:
        "Check whether the current user may see (every team member) or manage (team managers and notification admins) a team's notification channels and follows.",
    },
    userType: "user",
    access: [],
    accessNote: {
      summary:
        "handler-enforced: answers for the caller only; reveals no team data.",
    },
  })
    .input(z.object({ teamId: TeamIdSchema }))
    .output(z.object({ canManage: z.boolean(), canView: z.boolean() })),

  listTeamChannelStrategies: proc({
    ai: {
      label: "List delivery channels for teams",
      effect: "read",
      description:
        "List the delivery channels (Slack, Discord, email, webhook, Telegram and so on) a team can send its alerts to on this instance, with the address schema of each. Use before {{tool:notification.proposeTeamChannel}}.",
    },
    userType: "user",
    access: [],
    accessNote: manageAccessNote,
  })
    .input(z.object({ teamId: TeamIdSchema }))
    .output(z.array(TeamChannelStrategySchema)),

  searchTeamDestinations: proc({
    ai: {
      label: "Search team destinations",
      effect: "read",
      description:
        "Search the destinations a team channel strategy can find on its own (for example Backstage groups), to pick a team channel address instead of typing it.",
    },
    userType: "user",
    access: [],
    accessNote: manageAccessNote,
  })
    .route({ method: "POST" })
    .input(
      z.object({
        teamId: TeamIdSchema,
        strategyQualifiedId: ResourceIdSchema,
        query: z.string().max(200).default(""),
      }),
    )
    .output(z.array(TeamDestinationOptionSchema)),

  listTeamChannels: proc({
    ai: {
      label: "List team channels",
      effect: "read",
      description:
        "List a team's notification channels (shared Slack channels, mailing lists, webhooks) with whether each is verified and enabled, its schedule (instant or digest, quiet hours) and when it last delivered.",
    },
    userType: "user",
    access: [],
    accessNote: viewAccessNote,
  })
    .input(z.object({ teamId: TeamIdSchema }))
    .output(z.array(TeamChannelSchema)),

  getTeamChannel: proc({
    docs: {
      summary: "Get the name of one team channel",
      description:
        "Returns the id, team and name of a channel the caller may see, otherwise null. Used to name a channel on the assistant's confirm cards.",
    },
    ai: { exclude: "Names one channel by id for confirm cards; listTeamChannels reads channels." },
    operationType: "query",
    userType: "user",
    access: [],
    accessNote: {
      summary:
        "handler-enforced: answers only for a channel of a team the caller may see (member or notification admin), otherwise null.",
    },
  })
    .input(z.object({ id: z.string().min(1).max(100) }))
    .output(z.object({ id: z.string(), teamId: z.string(), name: z.string() }).nullable()),

  createTeamChannel: proc({
    docs: {
      summary: "Add a channel to a team and send it a verification code",
      description:
        "Stores the team's destination and sends a 6-digit code to it. Nothing else is delivered until a team manager types the code back with confirmTeamChannel.",
      sideEffects: [
        "Stores the channel.",
        "Sends a verification code message to the destination.",
      ],
      errors: [
        { code: "FORBIDDEN", when: "The caller does not manage the team." },
        { code: "BAD_REQUEST", when: "The strategy is unknown, disabled, cannot serve teams, or the address is invalid." },
      ],
    },
    ai: { handTool: notificationTeamAiTools.proposeTeamChannel },
    operationType: "mutation",
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: manageAccessNote,
  })
    .input(CreateTeamChannelInputSchema)
    .output(z.object({ id: z.string(), code: TeamChannelCodeResultSchema })),

  updateTeamChannel: proc({
    docs: {
      summary: "Rename, enable, disable, reschedule or re-address a team channel",
      description:
        "Changing the address clears the verification and sends a code to the new address (returned as `code`, the same as on create); confirm it before the channel receives alerts again. Leave a secret address field blank to keep the stored one, or send null to remove it. `schedule` sets instant delivery or an hourly / daily digest and quiet hours.",
      sideEffects: [
        "Updates the channel.",
        "Sends a verification code to a changed address.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Update team channel",
      effect: "mutate",
      names: {
        id: { noun: "team channel", read: { procedure: "getTeamChannel", args: { id: "$id" } } },
      },
      description:
        "Rename a team channel, turn it on or off, set its schedule (instant, hourly or daily digest, quiet hours), or change its address (a code is sent there; ask the user to read it back for {{tool:notification.confirmTeamChannel}}). Find channel ids with {{tool:notification.listTeamChannels}}.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: manageAccessNote,
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: z.string().min(1).max(100),
        name: z.string().trim().min(1).max(100).optional(),
        enabled: z.boolean().optional(),
        address: AddressInputSchema.optional(),
        schedule: TeamChannelScheduleSchema.optional(),
      }),
    )
    .output(
      z.object({
        /** Present when the address changed: the code sent to the new address. */
        code: TeamChannelCodeResultSchema.optional(),
      }),
    ),

  deleteTeamChannel: proc({
    docs: {
      summary: "Remove a team channel",
      sideEffects: ["Deletes the channel and its delivery log."],
      idempotent: true,
    },
    ai: {
      label: "Delete team channel",
      effect: "destructive",
      names: {
        id: { noun: "team channel", read: { procedure: "getTeamChannel", args: { id: "$id" } } },
      },
      description:
        "Remove a channel from a team; its alerts stop going there. Find channel ids with {{tool:notification.listTeamChannels}}.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: manageAccessNote,
  })
    .input(z.object({ id: z.string().min(1).max(100) }))
    .output(z.void()),

  sendTeamChannelCode: proc({
    docs: {
      summary: "Send a new verification code to a team channel",
      sideEffects: ["Sends a code message to the destination."],
      errors: [{ code: "FORBIDDEN", when: "The caller does not manage the team." }],
    },
    ai: {
      label: "Send team channel code",
      effect: "mutate",
      names: {
        id: { noun: "team channel", read: { procedure: "getTeamChannel", args: { id: "$id" } } },
      },
      description:
        "Send a fresh 6-digit verification code to a team channel (for example after it expired). Limited to 5 sends per team per minute.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: manageAccessNote,
  })
    .input(z.object({ id: z.string().min(1).max(100) }))
    .output(TeamChannelCodeResultSchema),

  confirmTeamChannel: proc({
    docs: {
      summary: "Confirm a team channel with the code it received",
      sideEffects: ["Marks the channel verified; it receives alerts from now on."],
    },
    ai: {
      label: "Confirm team channel",
      effect: "mutate",
      names: {
        id: { noun: "team channel", read: { procedure: "getTeamChannel", args: { id: "$id" } } },
        challengeId: { internal: true },
      },
      description:
        "Confirm a team channel with the 6-digit code that arrived there. Only the person who sent the code can confirm it, so ask the user to read the code from the channel.",
    },
    userType: "user",
    interactiveOnly: true,
    access: [],
    accessNote: manageAccessNote,
  })
    .input(
      z.object({
        id: z.string().min(1).max(100),
        challengeId: z.string().min(1).max(100),
        code: z.string().min(1).max(20),
      }),
    )
    .output(ConfirmTeamChannelResultSchema),

  getTeamFollowStates: proc({
    ai: {
      label: "Get team follow states",
      effect: "read",
      description:
        "Check what a team hears about each of a list of resources (systems, groups, incidents): its follow or mute and, per alert type, whether it is followed, muted or off.",
    },
    userType: "user",
    access: [],
    accessNote: manageAccessNote,
  })
    .route({ method: "POST" })
    .input(
      z.object({
        teamId: TeamIdSchema,
        items: z.array(FollowStateItemSchema).max(500),
      }),
    )
    .output(z.array(FollowStateSchema)),

  setTeamFollow: proc({
    docs: {
      summary: "Follow or mute a resource for a team",
      description:
        "Stores the team's follow (or mute) on one resource, replacing any earlier one. The team's channels receive matching notifications the team can read.",
      sideEffects: ["Stores the setting; the next notification about the resource uses it."],
      errors: [
        { code: "FORBIDDEN", when: "The caller does not manage the team." },
        { code: "NOT_FOUND", when: "The team cannot read the resource." },
        { code: "BAD_REQUEST", when: "An alert type is unknown, cannot be followed on this resource, or is gated by a rule no current team manager holds." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Set team follow",
      effect: "mutate",
      description:
        "Follow or mute a resource (a system, group or incident) for a team so the team's channels get its notifications, optionally only some alert types, environments or a minimum importance. Find alert types with {{tool:notification.listAlertTypes}} and teams with {{tool:auth.getMyManagingTeams}}.",
    },
    userType: "user",
    access: [],
    accessNote: manageAccessNote,
  })
    .input(
      FollowRefSchema.extend({
        teamId: TeamIdSchema,
        setting: FollowSettingSchema,
        label: z.string().max(200).optional(),
      }),
    )
    .output(z.void()),

  unfollowTeam: proc({
    docs: {
      summary: "Remove a team's follow or mute on a resource",
      sideEffects: ["Deletes the setting; coverage from parents applies again."],
      idempotent: true,
    },
    ai: {
      label: "Unfollow team",
      effect: "mutate",
      description:
        "Remove a team's own follow or mute on a resource. Find them with {{tool:notification.listTeamFollows}}.",
    },
    userType: "user",
    access: [],
    accessNote: manageAccessNote,
  })
    .input(FollowRefSchema.extend({ teamId: TeamIdSchema }))
    .output(z.void()),

  listTeamFollows: proc({
    ai: {
      label: "List team follows",
      effect: "read",
      description:
        "List everything a team follows or has muted for its channels, with the alert types and minimum importance of each.",
    },
    userType: "user",
    access: [],
    accessNote: viewAccessNote,
  })
    .input(z.object({ teamId: TeamIdSchema }))
    .output(z.array(MyFollowSchema)),
};
