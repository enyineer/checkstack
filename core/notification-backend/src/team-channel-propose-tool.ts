import { z } from "zod";
import {
  CreateTeamChannelInputSchema,
  NotificationApi,
  TeamChannelScheduleSchema,
  notificationTeamAiTools,
  type TeamChannel,
  type TeamChannelCodeResult,
} from "@checkstack/notification-common";
import type { AiFieldDiff, AiProposalPreview } from "@checkstack/ai-common";
import { ToolValidationError, type RegisteredAiTool } from "@checkstack/ai-backend-api";
import type { TeamChannelIssue, TeamChannelService } from "./team-channels";

/**
 * Input of `notification.proposeTeamChannel`: a whole team channel draft. With
 * `channelId` it edits that channel (an address change needs a new code);
 * without it, it creates one and sends the code.
 */
export const ProposeTeamChannelInputSchema = CreateTeamChannelInputSchema.extend({
  channelId: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe(
      "Edit this existing channel (its id from the team channel list). Omit to add a new channel.",
    ),
  enabled: z.boolean().optional().describe("Edit only: turn the channel on or off."),
  schedule: TeamChannelScheduleSchema.optional().describe(
    "When the channel receives alerts: instant, or an hourly / daily digest, with optional quiet hours. Omit to keep the current schedule (instant for a new channel).",
  ),
});
export type ProposeTeamChannelInput = z.infer<typeof ProposeTeamChannelInputSchema>;

export type ProposeTeamChannelResult =
  | { action: "created"; id: string; code: TeamChannelCodeResult; next: string }
  | { action: "updated"; id: string; code?: TeamChannelCodeResult; next: string };

function draftError(issues: TeamChannelIssue[]): ToolValidationError {
  return new ToolValidationError({
    message: `The team channel draft is invalid. Fix these and propose again:\n${issues
      .map((issue) => `- ${issue.path}: ${issue.message}`)
      .join("\n")}`,
    issues: issues.map((issue) => ({ path: [issue.path], message: issue.message })),
  });
}

const CONFIRM_HINT =
  "A 6-digit code was sent to the channel. Ask the user to read it there and confirm with notification.confirmTeamChannel (only the person who sent it can confirm). Nothing is delivered until then.";

/**
 * `notification.proposeTeamChannel` - add (or edit) a team's shared channel.
 * The dry run checks the caller manages the team and validates the whole
 * draft against the live strategies (enabled, serves teams, address schema,
 * egress guard). Apply runs `createTeamChannel` / `updateTeamChannel` as the
 * user, so the handler's manager check applies unchanged.
 */
export function createProposeTeamChannelTool({
  teamChannels,
}: {
  teamChannels: Pick<TeamChannelService, "validateDraft" | "withKeptSecrets" | "isNewAddress">;
}): RegisteredAiTool<ProposeTeamChannelInput, ProposeTeamChannelResult> {
  return {
    id: notificationTeamAiTools.proposeTeamChannel.id,
    label: "Propose a team notification channel",
    description:
      "Add a shared channel to a team (a Slack or Discord channel, a mailing list, a webhook, a Telegram group) so the alerts the team follows go there, or edit one (pass channelId). Find teams with {{tool:auth.getMyManagingTeams}} and channel types and their address fields with {{tool:notification.listTeamChannelStrategies}}. The draft is validated (the caller manages the team, the channel type is enabled and serves teams, the address matches its schema and passes the outbound URL guard) and rejected with every problem listed. Applying sends a 6-digit code to the channel (on an edit only when the address changed); the user confirms it with {{tool:notification.confirmTeamChannel}}. On an edit, leave secret address fields (webhook URLs, tokens) empty to keep the stored ones, or send null to remove one (for example the webhook URL when you switch to a picked channel). When the address changes, a stored secret has to be given again. Team channels get only what the team can read, on their schedule: instant, or an hourly / daily digest with optional quiet hours.",
    effect: "mutate",
    names: {
      strategyQualifiedId: { readable: true },
      channelId: { noun: "team channel", read: { procedure: "getTeamChannel", args: { id: "$id" } } },
    },
    input: ProposeTeamChannelInputSchema,
    // Offered to every signed-in user: team managers hold no global rule, and
    // the handler (canManageTeamChannels) is the authority on every call.
    requiredAccessRules: [],
    interactiveOnly: true,
    async dryRun({ input, rpcClient }): Promise<AiProposalPreview<ProposeTeamChannelInput>> {
      const client = rpcClient.forPlugin(NotificationApi);
      const { canManage } = await client.getTeamChannelAccess({ teamId: input.teamId });
      if (!canManage) {
        throw draftError([
          {
            path: "teamId",
            message:
              "You do not manage this team. Only its managers and notification admins can add channels.",
          },
        ]);
      }
      let current: TeamChannel | undefined;
      if (input.channelId) {
        const channels = await client.listTeamChannels({ teamId: input.teamId });
        current = channels.find((c) => c.id === input.channelId);
        if (!current) {
          throw draftError([
            { path: "channelId", message: "No such channel on this team. List them with notification.listTeamChannels." },
          ]);
        }
        if (current.strategyQualifiedId !== input.strategyQualifiedId) {
          throw draftError([
            {
              path: "strategyQualifiedId",
              message: "A channel's type cannot change; add a new channel instead.",
            },
          ]);
        }
      }
      const validated = await teamChannels.validateDraft({
        strategyQualifiedId: input.strategyQualifiedId,
        name: input.name,
        address: current
          ? await teamChannels.withKeptSecrets({
              channelId: current.id,
              strategyQualifiedId: current.strategyQualifiedId,
              address: input.address,
            })
          : input.address,
      });
      if (!validated.ok) throw draftError(validated.issues);
      const { destination } = validated.draft;
      if (!current) {
        return {
          summary: `Add "${input.name}" (${destination}) to the team and send it a verification code. Alerts the team follows and can read go there ${input.schedule && input.schedule.mode !== "instant" ? `as an ${input.schedule.mode} digest` : "instantly"} once the code is confirmed.`,
          payload: input,
        };
      }
      const diff: AiFieldDiff[] = [];
      if (current.name !== input.name) {
        diff.push({ path: "name", label: "Name", before: current.name, after: input.name });
      }
      const newAddress = await teamChannels.isNewAddress({
        channel: current,
        address: validated.draft.address.data,
      });
      if (newAddress) {
        // A webhook reads the same whatever its URL is: say it is another one.
        diff.push({
          path: "destination",
          label: "Sends to",
          before: current.destination,
          after:
            current.destination === destination
              ? `${destination} (a different address)`
              : destination,
        });
      }
      if (input.enabled !== undefined && input.enabled !== current.enabled) {
        diff.push({ path: "enabled", label: "On", before: current.enabled, after: input.enabled });
      }
      if (
        input.schedule !== undefined &&
        JSON.stringify(input.schedule) !== JSON.stringify(current.schedule)
      ) {
        diff.push({ path: "schedule", label: "When it sends", before: current.schedule, after: input.schedule });
      }
      const reverify = newAddress ? " The new address needs a new code." : "";
      return {
        summary: `Update team channel "${current.name}": ${
          diff.map((d) => d.label).join(", ") || "no changes"
        }.${reverify}`,
        payload: input,
        diff,
      };
    },
    async execute({ input, rpcClient }) {
      const client = rpcClient.forPlugin(NotificationApi);
      if (input.channelId) {
        const updated = await client.updateTeamChannel({
          id: input.channelId,
          name: input.name,
          address: input.address,
          ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
          ...(input.schedule === undefined ? {} : { schedule: input.schedule }),
        });
        return updated.code
          ? { action: "updated", id: input.channelId, code: updated.code, next: CONFIRM_HINT }
          : { action: "updated", id: input.channelId, next: "Saved. The address is unchanged, so no new code is needed." };
      }
      const created = await client.createTeamChannel({
        teamId: input.teamId,
        strategyQualifiedId: input.strategyQualifiedId,
        name: input.name,
        address: input.address,
      });
      if (input.schedule) {
        await client.updateTeamChannel({ id: created.id, schedule: input.schedule });
      }
      return { action: "created", id: created.id, code: created.code, next: CONFIRM_HINT };
    },
  };
}
