import { z } from "zod";
import { ActorSchema } from "@checkstack/common";
import { LogStreamIdSchema, LogPatternIdSchema } from "./ids";

/**
 * Pattern muting: a muted pattern keeps being stored, counted and listed, but
 * its lines stop counting toward ALERTING - the stream-wide severity metrics the
 * `window-metrics` health collector reports (and therefore its assertions and
 * the anomaly engine), the error-spike important event, and the error-triggered
 * fast-path health evaluation. Contrast with hiding, which keeps alerting
 * counts but stops persisting the raw lines.
 *
 * Muting is forward-only: lines are classified as muted at ingest time, so
 * muting never rewrites counts that were already recorded, and unmuting (or an
 * expiry passing) restores alerting from that moment on.
 */

/** Max characters of a mute reason. */
export const MAX_PATTERN_MUTE_REASON_CHARS = 500;

/** Who muted a pattern, when, why and until when. `until: null` = indefinitely. */
export const PatternMuteSchema = z.object({
  mutedAt: z.date(),
  mutedBy: ActorSchema,
  reason: z.string().nullable(),
  until: z.date().nullable(),
});
export type PatternMute = z.infer<typeof PatternMuteSchema>;

export const SetPatternMutedSchema = z
  .object({
    streamId: LogStreamIdSchema,
    patternId: LogPatternIdSchema,
    /** `true` mutes (or re-mutes, replacing reason/expiry); `false` unmutes. */
    muted: z.boolean(),
    /** Optional free-text reason, recorded with the mute. Ignored on unmute. */
    reason: z
      .string()
      .trim()
      .max(MAX_PATTERN_MUTE_REASON_CHARS)
      .optional()
      .describe("Why the pattern is muted (shown next to the pattern)."),
    /**
     * Optional expiry. After this instant the pattern alerts again without
     * anyone unmuting it. Omitted = muted until explicitly unmuted.
     */
    until: z.coerce
      .date()
      .optional()
      .describe("When the mute ends on its own. Omit to mute indefinitely."),
  })
  .describe("Mute or unmute a log pattern for alerting.");
export type SetPatternMuted = z.infer<typeof SetPatternMutedSchema>;

export const SetPatternMutedResultSchema = z.object({
  /** The pattern id the mute applied to. */
  patternId: z.string(),
  /** The resulting mute, or null after an unmute. */
  mute: PatternMuteSchema.nullable(),
  /**
   * Names of the health checks that watch this exact pattern. Those checks keep
   * evaluating (and notifying) while the pattern is muted - an explicit
   * per-pattern check is a deliberate signal, not stream noise - so the UI warns
   * the user about them.
   */
  referencingChecks: z.array(z.string()),
});
export type SetPatternMutedResult = z.infer<typeof SetPatternMutedResultSchema>;

/**
 * Whether a stored mute is in effect at `now`. A mute with no expiry is always
 * active; one with an expiry is active strictly before it.
 */
export function isMuteActive({
  until,
  now,
}: {
  until: Date | null;
  now: Date;
}): boolean {
  return until === null || until.getTime() > now.getTime();
}

/**
 * Validate a requested mute expiry against `now`: an expiry must lie in the
 * future, or the mute would be a no-op. Returns an error message, or null when
 * the request is acceptable (including when no expiry was given).
 */
export function validateMuteExpiry({
  until,
  now,
}: {
  until: Date | undefined;
  now: Date;
}): string | null {
  if (until === undefined) return null;
  if (Number.isNaN(until.getTime())) return "The mute expiry is not a valid date.";
  if (until.getTime() <= now.getTime()) {
    return "The mute expiry must be in the future.";
  }
  return null;
}
