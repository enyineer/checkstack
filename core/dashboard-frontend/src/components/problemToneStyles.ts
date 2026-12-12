import type { StatusOrNeutral } from "@checkstack/common";
import type { SystemSignalTone } from "@checkstack/catalog-common";
import { TRIAGE_TONE_BUCKETS } from "@checkstack/triage-common";

/**
 * How a system's worst signal tone reads on the dashboard: the Porcelain
 * status kind (glyph + colour, rendered by `StatusBadge` / `StatusGlyph`) and
 * the word shown next to it. Mirrors catalog's `signalStatusKind`: error ->
 * down, warn -> degraded, info -> neutral (no glyph, D7). The labels match the
 * fleet header's filter vocabulary.
 */
export interface ProblemToneStyle {
  /** Status kind for the glyph / badge. `neutral` draws no glyph. */
  status: StatusOrNeutral;
  /** Human label for the badge, matching the header filter vocabulary. */
  label: string;
}

/**
 * The shared triage health buckets (`TRIAGE_TONE_BUCKETS`): Home's summary
 * strip reads the same Critical / Degraded / Watch words and statuses.
 */
export const problemToneStyles: Readonly<
  Record<SystemSignalTone, ProblemToneStyle>
> = TRIAGE_TONE_BUCKETS;

/** Pick the tone style set for a system's worst tone. */
export function resolveProblemToneStyle(
  tone: SystemSignalTone,
): ProblemToneStyle {
  return problemToneStyles[tone];
}

/** Pluralized caption for a signal count (e.g. "1 signal" vs "3 signals"). */
export function signalCountCaption(count: number): string {
  return count === 1 ? "signal" : "signals";
}
