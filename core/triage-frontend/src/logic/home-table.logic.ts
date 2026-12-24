import {
  TRIAGE_TONES_WORST_FIRST,
  TRIAGE_TONE_BUCKETS,
  countTones,
  type TriageGroup,
  type TriageTone,
} from "@checkstack/triage-common";
import { countLabel, type StatusOrNeutral } from "@checkstack/common";
import { ageText } from "./group.logic";

/** How many issue chips a row shows before folding the rest into "+N". */
export const MAX_ISSUE_CHIPS = 3;

/** Up to this many rows, every row starts expanded. */
export const AUTO_EXPAND_MAX_ROWS = 2;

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
 * The Problems column: the first {@link MAX_ISSUE_CHIPS} issue titles (triage
 * already sorts them worst first), equal ones merged ("... (2 problems)", so no
 * two chips read the same), a "+N" for the rest, and a downstream chip
 * when other systems are folded under this one.
 */
export function issueChips({
  group,
  max = MAX_ISSUE_CHIPS,
  environmentNames,
}: {
  group: Pick<TriageGroup, "issues" | "downstreamSystemIds">;
  max?: number;
  /** Environment id -> name; a chip adds the name of its issue's environment. */
  environmentNames?: ReadonlyMap<string, string>;
}): IssueChipSummary {
  const merged = new Map<string, { id: string; count: number }>();
  for (const issue of group.issues) {
    // An incident has a row of its own: only its number here, not its title again.
    const base =
      issue.reference && issue.spanningId
        ? issue.reference
        : issue.reference
          ? `${issue.reference} ${issue.title}`
          : issue.title;
    const environment = issue.environmentId
      ? environmentNames?.get(issue.environmentId)
      : undefined;
    const label = environment ? `${base} (${environment})` : base;
    const known = merged.get(label);
    if (known) known.count += 1;
    else merged.set(label, { id: issue.id, count: 1 });
  }
  const all = [...merged].map(([label, { id, count }]) => ({
    id,
    label: count > 1 ? `${label} (${countLabel({ count, singular: "problem" })})` : label,
  }));
  const downstream = group.downstreamSystemIds.length;
  return {
    chips: all.slice(0, max),
    moreCount: Math.max(0, all.length - max),
    downstreamLabel: downstream > 0 ? `+${downstream} downstream` : null,
  };
}

/**
 * Whether a row is expanded: the user's own toggle when there is one, else
 * the row's DEFAULT, which is frozen the first time the row is seen
 * ({@link freezeRowDefault}): expanded when Home listed only
 * {@link AUTO_EXPAND_MAX_ROWS} or fewer rows at that moment (nothing to
 * scan, so show the detail straight away). A refetch that moves the row
 * count across the limit therefore never flips a row the user has not
 * touched. `rowCount` is only the fallback for a row nobody froze yet.
 */
export function isRowExpanded({
  rowId,
  toggled,
  defaults = {},
  rowCount,
}: {
  rowId: string;
  /** The user's explicit choices, keyed by row id. */
  toggled: Readonly<Record<string, boolean>>;
  /** Defaults frozen at first sight (see {@link freezeRowDefault}). */
  defaults?: Readonly<Record<string, boolean>>;
  rowCount: number;
}): boolean {
  return (
    toggled[rowId] ??
    defaults[rowId] ??
    rowCount <= AUTO_EXPAND_MAX_ROWS
  );
}

/**
 * Record a row's default the FIRST time it is seen, from the row count at
 * that moment; a row already recorded keeps its default. Returns the same
 * object when nothing is new, so it can sit in a ref without churn.
 */
export function freezeRowDefault({
  defaults,
  rowId,
  rowCount,
}: {
  defaults: Readonly<Record<string, boolean>>;
  rowId: string;
  rowCount: number;
}): Readonly<Record<string, boolean>> {
  if (rowId in defaults) return defaults;
  return { ...defaults, [rowId]: rowCount <= AUTO_EXPAND_MAX_ROWS };
}

/** What the Owner column says for one row. */
export type OwnerModel =
  | { kind: "owner"; team: string }
  | { kind: "editor"; team: string }
  | { kind: "none" };

/**
 * The owner of a row: the owning team, an editor team marked "(editor)" when
 * no team owns the system, or nobody. A team without an `ownerSource` (an
 * older backend) reads as the owner.
 */
export function ownerModel({
  group,
}: {
  group: Pick<TriageGroup, "ownerTeam" | "ownerSource">;
}): OwnerModel {
  if (!group.ownerTeam) return { kind: "none" };
  return group.ownerSource === "editor"
    ? { kind: "editor", team: group.ownerTeam.name }
    : { kind: "owner", team: group.ownerTeam.name };
}

/** The visible owner text: "Payments", "Payments (editor)" or "No owning team". */
export function ownerText({ model }: { model: OwnerModel }): string {
  if (model.kind === "none") return "No owning team";
  return model.kind === "editor" ? `${model.team} (editor)` : model.team;
}

/** "Ada is", or "Ada and 2 others are". */
const people = ({ name, others }: { name: string; others: number }): string =>
  others > 0 ? `${name} and ${others} other${others === 1 ? "" : "s"} are` : `${name} is`;

/**
 * Who has the row, in one line: "Alex Rivera is handling it, 44 min" once
 * somebody said so, "Ada is working on a problem here" when a problem names a
 * person but nobody took the whole row; others are counted. Null for nobody.
 */
export function handlingText({
  acknowledgement,
  responder,
  now,
}: {
  acknowledgement: TriageGroup["acknowledgement"];
  responder?: TriageGroup["responder"];
  now: Date;
}): string | null {
  if (acknowledgement) {
    const others = responder
      ? (responder.others ?? 0) + (responder.userId === acknowledgement.byUserId ? 0 : 1)
      : 0;
    const age = ageText({ since: acknowledgement.at, now });
    return `${people({ name: acknowledgement.byName, others })} handling it${age === "" || age === "now" ? "" : `, ${age}`}`;
  }
  if (!responder) return null;
  return `${people({ name: responder.name, others: responder.others ?? 0 })} working on a problem here`;
}

/** One clickable count of the summary strip. */
export interface SummaryCount {
  tone: TriageTone;
  count: number;
  /** The word next to the number ("Down"). */
  word: string;
  status: StatusOrNeutral;
  /** Accessible name of the filter button ("Show only down"). */
  filterLabel: string;
}

/** The Down / Degraded / Watch counts of the listed rows, worst first; empty ones are left out. */
export function summaryCounts({
  rows,
}: {
  rows: readonly { tone: TriageTone }[];
}): SummaryCount[] {
  const counts = countTones({ tones: rows.map((row) => row.tone) });
  return TRIAGE_TONES_WORST_FIRST.filter((tone) => counts[tone] > 0).map((tone) => {
    const word = TRIAGE_TONE_BUCKETS[tone].label;
    return {
      tone,
      count: counts[tone],
      word,
      status: TRIAGE_TONE_BUCKETS[tone].status,
      filterLabel: `Show only ${word.toLowerCase()}`,
    };
  });
}

/** The line over a filtered list: "Showing 2 of 5: only down". */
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
  if (shown === 0) return `Nothing is ${word} right now.`;
  return `Showing ${shown} of ${total}: only ${word}`;
}
