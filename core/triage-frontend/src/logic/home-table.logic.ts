import { STATUS_WORD } from "@checkstack/common";
import {
  TRIAGE_TONES_WORST_FIRST,
  TRIAGE_TONE_BUCKETS,
  countGroupsByTone,
  groupTone,
  type GetIssuesOutput,
  type TriageGroup,
  type TriageTone,
} from "@checkstack/triage-common";
import type { StatusOrNeutral } from "@checkstack/common";
import { countWithUnit } from "./group.logic";

/** How many issue chips a row shows before folding the rest into "+N". */
export const MAX_ISSUE_CHIPS = 3;

/** Up to this many problem systems, every row starts expanded. */
export const AUTO_EXPAND_MAX_GROUPS = 2;

/** One issue chip in the Issues column. */
export interface IssueChip {
  id: string;
  /** The issue title, led by its reference (`INC-208 Checkout down`) when it has one. */
  label: string;
}

/** The Issues column of one row. */
export interface IssueChipSummary {
  chips: IssueChip[];
  /** Issues beyond {@link MAX_ISSUE_CHIPS} ("+2"); 0 when all fit. */
  moreCount: number;
  /** "+N downstream" chip text, or null when the group affects no other system. */
  downstreamLabel: string | null;
}

/**
 * The Issues column: the first {@link MAX_ISSUE_CHIPS} issue titles (triage
 * already sorts them worst first), a "+N" for the rest, and a downstream chip
 * when other systems are folded under this one.
 */
export function issueChips({
  group,
  max = MAX_ISSUE_CHIPS,
}: {
  group: Pick<TriageGroup, "issues" | "downstreamSystemIds">;
  max?: number;
}): IssueChipSummary {
  const chips = group.issues.slice(0, max).map((issue) => ({
    id: issue.id,
    label: issue.reference ? `${issue.reference} ${issue.title}` : issue.title,
  }));
  const downstream = group.downstreamSystemIds.length;
  return {
    chips,
    moreCount: Math.max(0, group.issues.length - max),
    downstreamLabel: downstream > 0 ? `+${downstream} downstream` : null,
  };
}

/** The rows a tone filter keeps; every row when no filter is set. */
export function filterGroupsByTone<
  T extends Pick<TriageGroup, "status" | "worstSeverity">,
>({
  groups,
  tone,
}: {
  groups: readonly T[];
  tone: TriageTone | null;
}): T[] {
  if (tone === null) return [...groups];
  return groups.filter((group) => groupTone({ group }) === tone);
}

/**
 * Whether a row is expanded: the user's own toggle when there is one, else
 * expanded when Home lists only {@link AUTO_EXPAND_MAX_GROUPS} or fewer
 * systems (nothing to scan, so show the detail straight away).
 */
export function isRowExpanded({
  systemId,
  toggled,
  groupCount,
}: {
  systemId: string;
  /** The user's explicit choices, keyed by system id. */
  toggled: Readonly<Record<string, boolean>>;
  groupCount: number;
}): boolean {
  return toggled[systemId] ?? groupCount <= AUTO_EXPAND_MAX_GROUPS;
}

/** The Owner column: the owning team and, when someone has it, who acknowledged it. */
export function ownerCell({
  group,
}: {
  group: Pick<TriageGroup, "ownerTeam" | "acknowledgement">;
}): { owner: string | null; acknowledged: string | null } {
  return {
    owner: group.ownerTeam?.name ?? null,
    acknowledged: group.acknowledgement
      ? `Acked by ${group.acknowledgement.byName}`
      : null,
  };
}

/** One clickable count of the summary strip. */
export interface SummaryCount {
  tone: TriageTone;
  count: number;
  /** Lowercase word after the number ("critical"). */
  word: string;
  status: StatusOrNeutral;
  /** Accessible name of the filter button ("Show only critical systems"). */
  filterLabel: string;
}

/** The Critical / Degraded / Watch counts of the summary strip, worst first. */
export function summaryCounts({
  groups,
}: {
  groups: GetIssuesOutput["groups"];
}): SummaryCount[] {
  const counts = countGroupsByTone({ groups });
  return TRIAGE_TONES_WORST_FIRST.map((tone) => {
    const word = TRIAGE_TONE_BUCKETS[tone].label.toLowerCase();
    return {
      tone,
      count: counts[tone],
      word,
      status: TRIAGE_TONE_BUCKETS[tone].status,
      filterLabel: `Show only ${word} systems`,
    };
  });
}

/** "18 healthy", or null when the healthy count is unknown. */
export function healthyCountText({
  count,
}: {
  count: number | null;
}): string | null {
  // The glossary word ("up"), as on every status glyph (UX critic M1).
  return count === null
    ? null
    : `${count.toLocaleString("en-US")} ${STATUS_WORD.up.toLowerCase()}`;
}

/** The line under a filtered table that hides rows: "Showing 2 critical systems of 5." */
export function filterNoteText({
  tone,
  shown,
  total,
}: {
  tone: TriageTone;
  shown: number;
  total: number;
}): string {
  const word = TRIAGE_TONE_BUCKETS[tone].label.toLowerCase();
  if (shown === 0) return `No ${word} systems right now.`;
  return `Showing ${countWithUnit({ count: shown, unit: `${word} systems` })} of ${total}.`;
}
