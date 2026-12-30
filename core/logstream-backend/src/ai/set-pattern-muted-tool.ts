import { z } from "zod";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import {
  LogstreamApi,
  MAX_PATTERN_MUTE_REASON_CHARS,
  logstreamAccess,
  type SetPatternMutedResult,
  logstreamAiTools,
} from "@checkstack/logstream-common";

/** Longest mute the tool accepts (90 days); longer = mute indefinitely. */
const MAX_MUTE_HOURS = 24 * 90;

/**
 * Model-facing input. A relative `muteForHours` instead of an absolute expiry:
 * models are unreliable at producing correct future timestamps, and the
 * conversion happens server-side against the real clock.
 */
export const SetPatternMutedToolInputSchema = z.object({
  streamId: z.string().describe("The log stream id, from the stream list."),
  patternId: z
    .string()
    .describe("The pattern id, from the stream's pattern list."),
  muted: z.boolean().describe("true to mute the pattern, false to unmute it."),
  reason: z
    .string()
    .max(MAX_PATTERN_MUTE_REASON_CHARS)
    .optional()
    .describe("Why the pattern is muted. Recorded and shown next to it."),
  muteForHours: z
    .number()
    .int()
    .min(1)
    .max(MAX_MUTE_HOURS)
    .optional()
    .describe(
      "Mute for this many hours, then alert again automatically. Omit to mute until someone unmutes it.",
    ),
});
export type SetPatternMutedToolInput = z.infer<
  typeof SetPatternMutedToolInputSchema
>;

function describeChange({
  input,
}: {
  input: SetPatternMutedToolInput;
}): string {
  if (!input.muted) {
    return `Unmute pattern "${input.patternId}" on stream "${input.streamId}": its lines count toward alerting again from now on.`;
  }
  const duration = input.muteForHours
    ? `for ${input.muteForHours} hour(s)`
    : "until someone unmutes it";
  const reason = input.reason ? ` Reason: ${input.reason}` : "";
  return `Mute pattern "${input.patternId}" on stream "${input.streamId}" ${duration}: its lines are still stored and counted, but stop counting toward error metrics and alerts.${reason}`;
}

/**
 * `logstream.setPatternMuted` - mute or unmute a log pattern for alerting.
 *
 * `effect: "mutate"` - reversible (unmute restores alerting), so it auto-applies
 * in AUTO mode and is confirm-gated in APPROVE mode via propose/apply. Calls the
 * real `setPatternMuted` procedure through the USER-SCOPED client, so the
 * contract's `operate` + per-stream team gate applies exactly as in the UI, and
 * the mute is recorded as that user.
 */
export function createSetPatternMutedTool({
  now = () => new Date(),
}: {
  now?: () => Date;
} = {}): RegisteredAiTool<SetPatternMutedToolInput, SetPatternMutedResult> {
  return {
    id: logstreamAiTools.setPatternMuted.id,
    label: "Mute or unmute a log pattern",
    description:
      "Mute or unmute a log pattern for alerting. A muted pattern's lines are still stored, searchable and counted, but no longer count toward the stream's error metrics, error-rate health checks, anomaly detection or error-spike events. Health checks that watch this exact pattern keep alerting. Use muteForHours for a temporary mute. Find the ids with {{tool:logstream.listStreams}} and {{tool:logstream.listPatterns}} first.",
    effect: "mutate",
    names: {
      streamId: { resource: "logstream.stream", noun: "log stream" },
      patternId: {
        noun: "log pattern",
        read: {
          procedure: "listPatterns",
          input: { limit: 500, includeHidden: true },
          args: { streamId: "streamId", ids: "$ids" },
          label: "\"{current.template}\"",
        },
      },
    },
    input: SetPatternMutedToolInputSchema,
    requiredAccessRules: [
      logstreamAccess.operate.qualifiedId,
    ],
    async dryRun({ input }) {
      return { summary: describeChange({ input }), payload: input };
    },
    async execute({ input, rpcClient }) {
      const until =
        input.muted && input.muteForHours
          ? new Date(now().getTime() + input.muteForHours * 3_600_000)
          : undefined;
      return rpcClient.forPlugin(LogstreamApi).setPatternMuted({
        streamId: input.streamId,
        patternId: input.patternId,
        muted: input.muted,
        reason: input.muted ? input.reason : undefined,
        until,
      });
    },
  };
}
