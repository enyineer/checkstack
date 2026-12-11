import { worstStatus, type StatusKind, type StatusOrNeutral } from "@checkstack/common";
import type { TriageGroup, TriageTone } from "./schemas";
import { severityToTone } from "./severity";

/**
 * The health buckets a list of problem systems is summarised in: Critical,
 * Degraded and Watch (a system's WORST severity as a tone), plus the healthy
 * systems of the scope. Home's summary strip and the `dashboard.system-health`
 * widget read the same buckets, so a system counts the same on both.
 */
export interface TriageToneBucket {
  /** Status kind for the glyph / colour. `neutral` draws no glyph. */
  status: StatusOrNeutral;
  /** Sentence-case word ("Critical"). */
  label: string;
}

/**
 * Each tone's bucket: error -> Critical (down), warn -> Degraded, info ->
 * Watch. "Watch" is not a status, so it reads neutral (word only, no glyph).
 */
export const TRIAGE_TONE_BUCKETS: Readonly<Record<TriageTone, TriageToneBucket>> = {
  error: { status: "down", label: "Critical" },
  warn: { status: "degraded", label: "Degraded" },
  info: { status: "neutral", label: "Watch" },
};

/** The tones worst first (the order counts and filters read in). */
export const TRIAGE_TONES_WORST_FIRST: readonly TriageTone[] = [
  "error",
  "warn",
  "info",
];

/** Problem systems per tone; each system counted once, by its worst tone. */
export interface TriageToneCounts {
  error: number;
  warn: number;
  info: number;
}

/** The bucket tone of one group: its worst severity (`critical` and `error` are both `error`). */
export function groupTone({
  group,
}: {
  group: Pick<TriageGroup, "worstSeverity">;
}): TriageTone {
  return severityToTone({ severity: group.worstSeverity });
}

/** Count tones (one entry per problem system). */
export function countTones({
  tones,
}: {
  tones: Iterable<TriageTone>;
}): TriageToneCounts {
  const counts: TriageToneCounts = { error: 0, warn: 0, info: 0 };
  for (const tone of tones) counts[tone] += 1;
  return counts;
}

/** Count the groups of a `triage.getIssues` answer by their worst tone. */
export function countGroupsByTone({
  groups,
}: {
  groups: ReadonlyArray<Pick<TriageGroup, "worstSeverity">>;
}): TriageToneCounts {
  return countTones({ tones: groups.map((group) => groupTone({ group })) });
}

/**
 * The ONE count of the systems that need attention, for every number Home
 * shows about them: the summary line, the tone legend (same groups through
 * {@link countGroupsByTone}), the sidebar badge (`unacknowledged`) and the
 * favicon (`worstStatus`). The backend's `getIssueCount` returns exactly this
 * for the same groups (UX re-check M11: "7 open problems", "3 critical", a
 * badge of 3 and 4 listed problems on one screen).
 */
export function countGroups({
  groups,
}: {
  groups: ReadonlyArray<Pick<TriageGroup, "acknowledgement" | "status">>;
}): {
  unacknowledged: number;
  total: number;
  worstStatus: StatusKind | null;
} {
  return {
    unacknowledged: groups.filter((group) => !group.acknowledgement).length,
    total: groups.length,
    worstStatus: worstStatus({ statuses: groups.map((group) => group.status) }) ?? null,
  };
}
