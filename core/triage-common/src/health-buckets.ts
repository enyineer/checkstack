import { worstStatus, type StatusKind, type StatusOrNeutral } from "@checkstack/common";
import type { TriageGroup, TriageTone } from "./schemas";
import { severityToTone } from "./severity";
import { resolveSystemStatus } from "./system-status";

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

/**
 * The bucket tone of a resolved status kind: `down` is Critical, `degraded`
 * and `nodata` are Degraded, and the planned or absent states (`maintenance`,
 * `paused`, `up`) are Watch. This keeps a system in the bucket its row badge
 * shows, so a system with a major incident counts as Degraded (its status),
 * never Critical (its severity).
 */
const TONE_BY_STATUS: Readonly<Record<StatusKind, TriageTone>> = {
  down: "error",
  degraded: "warn",
  nodata: "warn",
  maintenance: "info",
  paused: "info",
  up: "info",
};

/** The bucket tone of a resolved status kind. See {@link TONE_BY_STATUS}. */
export function statusTone({ status }: { status: StatusKind }): TriageTone {
  return TONE_BY_STATUS[status];
}

/**
 * The bucket tone of one group: the SAME system status every other surface
 * shows, resolved with {@link resolveSystemStatus} from the group's issue
 * verdict, mapped onto the Critical / Degraded / Watch buckets. A group whose
 * issues are all neutral carries no status, so it falls back to the neutral
 * tone of its worst severity.
 *
 * Home's summary strip, the dashboard's System health widget and the tone
 * filter all read this, so a system counts in the bucket its row badge shows:
 * a system with a major incident is Degraded (its status), never Critical (its
 * severity).
 */
export function groupTone({
  group,
}: {
  group: Pick<TriageGroup, "status" | "worstSeverity">;
}): TriageTone {
  if (!group.status) return severityToTone({ severity: group.worstSeverity });
  return statusTone({ status: resolveSystemStatus({ issueStatus: group.status }) });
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

/** Count the groups of a `triage.getIssues` answer by their status tone. */
export function countGroupsByTone({
  groups,
}: {
  groups: ReadonlyArray<Pick<TriageGroup, "status" | "worstSeverity">>;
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
