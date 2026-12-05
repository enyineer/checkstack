import type { PatternMute } from "@checkstack/logstream-common";

/** Mute durations offered in the mute dialog. */
export const MUTE_DURATIONS = [
  { id: "indefinite", label: "Until I unmute it", hours: null },
  { id: "1h", label: "1 hour", hours: 1 },
  { id: "24h", label: "24 hours", hours: 24 },
  { id: "7d", label: "7 days", hours: 24 * 7 },
  { id: "30d", label: "30 days", hours: 24 * 30 },
] as const;

export type MuteDurationId = (typeof MUTE_DURATIONS)[number]["id"];

/** The absolute expiry for a chosen duration, or undefined for indefinite. */
export function resolveMuteUntil({
  duration,
  now,
}: {
  duration: MuteDurationId;
  now: Date;
}): Date | undefined {
  const entry = MUTE_DURATIONS.find((d) => d.id === duration);
  if (!entry || entry.hours === null) return undefined;
  return new Date(now.getTime() + entry.hours * 3_600_000);
}

/**
 * One-line description of an active mute for the badge tooltip: who muted it,
 * until when, and why. Dates are formatted by the caller-supplied formatter so
 * this stays locale/timezone independent (and testable).
 */
export function describePatternMute({
  mute,
  formatDate,
}: {
  mute: PatternMute;
  formatDate: (date: Date) => string;
}): string {
  const who = mute.mutedBy.name ?? mute.mutedBy.id;
  const until = mute.until
    ? `until ${formatDate(new Date(mute.until))}`
    : "until someone unmutes it";
  const sentence = `Muted by ${who} on ${formatDate(new Date(mute.mutedAt))} ${until}.`;
  return mute.reason ? `${sentence} Reason: ${mute.reason}` : sentence;
}

/** Toast text after a mute, warning about checks that keep watching the pattern. */
export function describeMuteOutcome({
  referencingChecks,
}: {
  referencingChecks: readonly string[];
}): { message: string; warning: boolean } {
  if (referencingChecks.length === 0) {
    return {
      message:
        "Pattern muted - its lines are still stored and counted, but no longer count toward alerting",
      warning: false,
    };
  }
  return {
    message: `Pattern muted. ${referencingChecks.length} health check(s) watch this exact pattern and keep alerting on it: ${referencingChecks.join(", ")}`,
    warning: true,
  };
}
