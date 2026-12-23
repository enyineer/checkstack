import { formatNumber } from "@checkstack/ui";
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
  environmentNames,
}: {
  group: Pick<TriageGroup, "issues" | "downstreamSystemIds">;
  max?: number;
  /** Environment id -> name; a chip adds the name of its issue's environment. */
  environmentNames?: ReadonlyMap<string, string>;
}): IssueChipSummary {
  const chips = group.issues.slice(0, max).map((issue) => {
    const base = issue.reference ? `${issue.reference} ${issue.title}` : issue.title;
    const environment = issue.environmentId
      ? environmentNames?.get(issue.environmentId)
      : undefined;
    return {
      id: issue.id,
      label: environment ? `${base} (${environment})` : base,
    };
  });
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
 * the row's DEFAULT, which is frozen the first time the row is seen
 * ({@link freezeRowDefault}): expanded when Home listed only
 * {@link AUTO_EXPAND_MAX_GROUPS} or fewer systems at that moment (nothing to
 * scan, so show the detail straight away). A refetch that moves the group
 * count across the limit therefore never flips a row the user has not
 * touched. `groupCount` is only the fallback for a row nobody froze yet.
 */
export function isRowExpanded({
  systemId,
  toggled,
  defaults = {},
  groupCount,
}: {
  systemId: string;
  /** The user's explicit choices, keyed by system id. */
  toggled: Readonly<Record<string, boolean>>;
  /** Defaults frozen at first sight (see {@link freezeRowDefault}). */
  defaults?: Readonly<Record<string, boolean>>;
  groupCount: number;
}): boolean {
  return (
    toggled[systemId] ??
    defaults[systemId] ??
    groupCount <= AUTO_EXPAND_MAX_GROUPS
  );
}

/**
 * Record a row's default the FIRST time it is seen, from the group count at
 * that moment; a row already recorded keeps its default. Returns the same
 * object when nothing is new, so it can sit in a ref without churn.
 */
export function freezeRowDefault({
  defaults,
  systemId,
  groupCount,
}: {
  defaults: Readonly<Record<string, boolean>>;
  systemId: string;
  groupCount: number;
}): Readonly<Record<string, boolean>> {
  if (systemId in defaults) return defaults;
  return { ...defaults, [systemId]: groupCount <= AUTO_EXPAND_MAX_GROUPS };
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

/** The visible owner text: "Payments", "Payments (editor)" or "No owner". */
export function ownerText({ model }: { model: OwnerModel }): string {
  if (model.kind === "none") return "No owner";
  return model.kind === "editor" ? `${model.team} (editor)` : model.team;
}

/** "Responder: Ada" or, when others handle other problems, "Responder: Ada +2 others". */
export function responderText({
  responder,
}: {
  responder: { name: string; others?: number };
}): string {
  const others = responder.others ?? 0;
  if (others <= 0) return `Responder: ${responder.name}`;
  return `Responder: ${responder.name} +${others} other${others === 1 ? "" : "s"}`;
}

/**
 * The Owner column: the owner text, the person handling the problems
 * ("Responder: Ada", next to the team, never instead of it) and, when someone
 * has it, who acknowledged it.
 */
export function ownerCell({
  group,
}: {
  group: Pick<TriageGroup, "ownerTeam" | "ownerSource" | "acknowledgement" | "responder">;
}): { owner: string | null; responder: string | null; acknowledged: string | null } {
  const model = ownerModel({ group });
  return {
    owner: model.kind === "none" ? null : ownerText({ model }),
    responder: group.responder ? responderText({ responder: group.responder }) : null,
    acknowledged: group.acknowledgement
      ? `${group.acknowledgement.byName} is handling it`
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
    : `${formatNumber(count)} ${STATUS_WORD.up.toLowerCase()}`;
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
