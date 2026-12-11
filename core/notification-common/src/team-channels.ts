import { z } from "zod";
import { defineAiToolRef, proc, ResourceIdSchema } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import {
  FollowRefSchema,
  FollowSettingSchema,
  FollowStateItemSchema,
  FollowStateSchema,
  MyFollowSchema,
} from "./follows";

/**
 * Team channels: a team's shared destinations (a Slack channel, a mailing
 * list, a Backstage group) and what the team follows. Team managers (and
 * notification admins) configure them; a destination receives nothing until a
 * code sent there was typed back, and only notifications the TEAM can read.
 * Delivery is instant: no quiet hours or digests for teams.
 */

/** Hand-authored AI tools of team channels (registered by notification-backend). */
export const notificationTeamAiTools = {
  proposeTeamChannel: defineAiToolRef({
    pluginId: pluginMetadata.pluginId,
    name: "proposeTeamChannel",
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
  icon: z.string().optional(),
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
export type CreateTeamChannelInput = z.infer<typeof CreateTeamChannelInputSchema>;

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
      effect: "read",
      description:
        "Check whether the current user may manage a team's notification channels and follows (team managers and notification admins may).",
    },
    userType: "user",
    access: [],
    accessNote: {
      summary:
        "handler-enforced: answers for the caller only; reveals no team data.",
    },
  })
    .input(z.object({ teamId: TeamIdSchema }))
    .output(z.object({ canManage: z.boolean() })),

  listTeamChannelStrategies: proc({
    ai: {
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
      effect: "read",
      description:
        "List a team's notification channels (shared Slack channels, mailing lists, webhooks) with whether each is verified and enabled and when it last delivered.",
    },
    userType: "user",
    access: [],
    accessNote: manageAccessNote,
  })
    .input(z.object({ teamId: TeamIdSchema }))
    .output(z.array(TeamChannelSchema)),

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
    access: [],
    accessNote: manageAccessNote,
  })
    .input(CreateTeamChannelInputSchema)
    .output(z.object({ id: z.string(), code: TeamChannelCodeResultSchema })),

  updateTeamChannel: proc({
    docs: {
      summary: "Rename, enable, disable or re-address a team channel",
      description:
        "Changing the address clears the verification; send and confirm a new code before it receives alerts again.",
      sideEffects: ["Updates the channel."],
      idempotent: true,
    },
    ai: {
      effect: "mutate",
      description:
        "Rename a team channel, turn it on or off, or change its address (which needs a new code). Find channel ids with {{tool:notification.listTeamChannels}}.",
    },
    userType: "user",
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
      }),
    )
    .output(z.void()),

  deleteTeamChannel: proc({
    docs: {
      summary: "Remove a team channel",
      sideEffects: ["Deletes the channel and its delivery log."],
      idempotent: true,
    },
    ai: {
      effect: "destructive",
      description:
        "Remove a channel from a team; its alerts stop going there. Find channel ids with {{tool:notification.listTeamChannels}}.",
    },
    userType: "user",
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
      effect: "mutate",
      description:
        "Send a fresh 6-digit verification code to a team channel (for example after it expired). Limited to 5 sends per team per minute.",
    },
    userType: "user",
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
      effect: "mutate",
      description:
        "Confirm a team channel with the 6-digit code that arrived there. Only the person who sent the code can confirm it, so ask the user to read the code from the channel.",
    },
    userType: "user",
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
      effect: "read",
      description:
        "List everything a team follows or has muted for its channels, with the alert types and minimum importance of each.",
    },
    userType: "user",
    access: [],
    accessNote: manageAccessNote,
  })
    .input(z.object({ teamId: TeamIdSchema }))
    .output(z.array(MyFollowSchema)),
};
