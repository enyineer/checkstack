import { formatMeasuredValue } from "@checkstack/ui";
import {
  type DiffFact,
  type DiffGroup,
  type DiffItem,
  type FindingState,
  type ProblemStory,
  type ResolvedStoryLink,
  type StoryDiff,
  type StoryTrend,
} from "@checkstack/problems-common";
import { isHeadlineRedundant } from "./problem-display.logic";

/**
 * "Getting worse" / "Getting better" for an open problem. Undefined when there
 * is nothing to say: an unchanged problem, one nothing measured can tell about,
 * and a closed one, which has an end instead of a direction.
 */
export function trendLabel({
  trend,
  closed,
}: {
  trend: StoryTrend | undefined;
  closed: boolean;
}): string | undefined {
  if (closed) return undefined;
  if (trend === "worse") return "Getting worse";
  return trend === "better" ? "Getting better" : undefined;
}

const STATE_LABELS: Record<FindingState, string> = {
  failing: "Failing",
  new: "New",
  recovered: "Recovered",
  ok: "OK",
};

/**
 * The word of an item's state. On a CLOSED problem nothing is failing any
 * more, so a still-failing item reads "Was failing" (history, not a live
 * fault) instead of a red "Failing".
 */
export function findingStateLabel({
  state,
  closed = false,
}: {
  state: FindingState;
  closed?: boolean;
}): string {
  if (closed && (state === "failing" || state === "new")) return "Was failing";
  return STATE_LABELS[state];
}

/** The order items are listed in: what needs attention first. */
const STATE_RANK: Record<FindingState, number> = { failing: 0, new: 1, recovered: 2, ok: 3 };

/** Items sorted for display (stable inside a state) and the healthy ones split off for folding. */
export function splitHealthyItems({ items }: { items: DiffItem[] }): {
  attention: DiffItem[];
  healthy: DiffItem[];
} {
  const sorted = items
    .map((item, index) => ({ item, index }))
    .toSorted((a, b) => STATE_RANK[a.item.state] - STATE_RANK[b.item.state] || a.index - b.index)
    .map(({ item }) => item);
  return {
    attention: sorted.filter((item) => item.state !== "ok"),
    healthy: sorted.filter((item) => item.state === "ok"),
  };
}

/** "3 failing, 1 recovered": the one-line state of a group. */
export function groupSummary({
  group,
  closed = false,
}: {
  group: DiffGroup;
  closed?: boolean;
}): string {
  const parts: string[] = [];
  const failing = group.counts.failing + group.counts.new;
  if (failing > 0) parts.push(closed ? `${failing} affected` : `${failing} failing`);
  if (group.counts.recovered > 0) parts.push(`${group.counts.recovered} recovered`);
  if (parts.length === 0) parts.push("all OK");
  return parts.join(", ");
}

/** "1 item OK" / "4 items OK". */
export function healthyFoldLabel({ count }: { count: number }): string {
  return `${count} ${count === 1 ? "item" : "items"} OK`;
}

/** "+3 more" for chips beyond the limit; null when everything fits. */
export function chipOverflow({ total, limit }: { total: number; limit: number }): string | null {
  return total > limit ? `+${total - limit} more` : null;
}

/** The value of a fact: "786 s, was 246 s" when it moved, else the current (or last known) value. */
export function factValueText({ fact }: { fact: DiffFact }): string {
  const value = fact.now ?? fact.before;
  if (value === undefined) return "";
  const text = formatMeasuredValue({ value });
  return fact.changed && fact.before !== undefined && fact.now !== undefined
    ? `${text}, was ${formatMeasuredValue({ value: fact.before })}`
    : text;
}

export interface HeadlineFact {
  itemId: string;
  item: DiffItem;
  fact: DiffFact;
}

/**
 * Up to `limit` facts for the headline card: from the items that need
 * attention (failing, then new), preferring a fact that moved since the
 * problem opened. One fact per item so the card is not one noisy item, also
 * when an item is in several groups (one request that fails two rules).
 */
export function headlineFacts({
  diff,
  limit = 3,
}: {
  diff: StoryDiff;
  limit?: number;
}): HeadlineFact[] {
  const items = diff.groups
    .flatMap((group) => group.items)
    .filter((item) => item.state === "failing" || item.state === "new")
    .toSorted((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state]);
  const out: HeadlineFact[] = [];
  for (const [index, item] of items.entries()) {
    if (items.findIndex((other) => other.id === item.id) !== index) continue;
    const facts = items.filter((other) => other.id === item.id).flatMap((other) => other.facts);
    const fact = facts.find((f) => f.changed) ?? facts.find((f) => f.now !== undefined);
    if (fact) out.push({ itemId: item.id, item, fact });
    if (out.length >= limit) break;
  }
  return out;
}

/** The story links by role, in story order. */
export function partitionLinks({ links }: { links: ResolvedStoryLink[] }): {
  subjects: ResolvedStoryLink[];
  primary: ResolvedStoryLink | undefined;
  related: ResolvedStoryLink[];
} {
  return {
    subjects: links.filter((l) => l.link.role === "subject"),
    primary: links.find((l) => l.link.role === "primary"),
    related: links.filter((l) => l.link.role === "related"),
  };
}

/** How a closed problem's story is told: how it began, and what is worth saying about its end. */
export function whatHappened({
  title,
  story,
  storyAtOpen,
  failingAtClose,
  headlineText,
}: {
  title: string;
  story: ProblemStory;
  /** Null for a problem from before stories were kept. */
  storyAtOpen: ProblemStory | null;
  /** Items the last story still shows as failing: some kinds keep the last bad story at close. */
  failingAtClose: number;
  headlineText: (story: ProblemStory) => string;
}): { started?: string; ended?: string } {
  const adds = (text: string) => !isHeadlineRedundant({ title, headline: text });
  const start = headlineText(storyAtOpen ?? story);
  const end = headlineText(story);
  return {
    ...(adds(start) ? { started: start } : {}),
    // A story that still fails says what WAS wrong, not how it ended.
    ...(storyAtOpen && failingAtClose === 0 && end !== start && adds(end) ? { ended: end } : {}),
  };
}

/** `satelliteName` / `systemId` -> "Satellite name" / "System id": evidence field names read as labels. */
export function humanizeKey({ key }: { key: string }): string {
  const spaced = key
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return spaced.length === 0 ? key : spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
