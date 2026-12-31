import { z } from "zod";
import { FollowImportanceSchema } from "./follows";

/**
 * What one delivery channel of a person receives. On-call alerts (urgency
 * `page`) always come through; this only narrows everything else. The bell in
 * the app always receives everything.
 */
export const ChannelSendScopeSchema = z.enum(["on-call", "everything"]);
export type ChannelSendScope = z.infer<typeof ChannelSendScopeSchema>;

export const ChannelFilterSchema = z.object({
  send: ChannelSendScopeSchema.describe(
    "on-call: only on-call alerts. everything: on-call alerts and everything the person follows.",
  ),
  minImportance: FollowImportanceSchema.describe(
    "Lowest importance of followed notifications the channel receives (info = all). Only used when send is everything. On-call alerts are not affected.",
  ),
  includeRecoveries: z
    .boolean()
    .describe(
      "Whether the channel is also told when something is over (a recovery, a resolved incident, a finished maintenance). Only used when send is everything.",
    ),
});
export type ChannelFilter = z.infer<typeof ChannelFilterSchema>;

/** The filter of a channel that declares none: everything, as before. */
export const DEFAULT_CHANNEL_FILTER: ChannelFilter = {
  send: "everything",
  minImportance: "info",
  includeRecoveries: true,
};

/**
 * Where a notification stands in the life of what it is about: `opened` (it
 * began), `update` (it changed or is still there) or `over` (it recovered,
 * was resolved or finished). A channel can be told to leave out `over`
 * messages, so set it on every message that says something ended. A summary
 * message about several things is `over` only when all of them are over.
 */
export const NotificationStageSchema = z.enum(["opened", "update", "over"]);
export type NotificationStage = z.infer<typeof NotificationStageSchema>;
