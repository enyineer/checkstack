import {
  type DiffFact,
  type DiffGroup,
  type DiffItem,
  type FindingState,
  type ResolvedStoryLink,
  type StoryDiff,
  type StoryTrend,
} from "@checkstack/problems-common";

/** "Getting worse" / "Same as when it opened" / "Getting better" (or, once closed, how it ended). */
export function trendLabel({
  trend,
  closed,
}: {
  trend: StoryTrend;
  closed: boolean;
}): string {
  if (closed) {
    return { worse: "Ended worse than it began", same: "Ended unchanged from when it began", better: "Ended better than it began" }[trend];
  }
  return { worse: "Trend: getting worse", same: "Trend: unchanged since it opened", better: "Trend: getting better" }[trend];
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

/** The value of a fact: `before → now` when it moved, else the current (or last known) value. */
export function factValueText({ fact }: { fact: DiffFact }): string {
  if (fact.changed && fact.before !== undefined && fact.now !== undefined) {
    return `${fact.before} → ${fact.now}`;
  }
  return fact.now ?? fact.before ?? "";
}

/** Spoken form of a moved value for assistive tech: "was 246 s, now 786 s". */
export function factChangeAria({ fact }: { fact: DiffFact }): string | undefined {
  return fact.changed && fact.before !== undefined && fact.now !== undefined
    ? `was ${fact.before}, now ${fact.now}`
    : undefined;
}

export interface HeadlineFact {
  itemId: string;
  item: DiffItem;
  fact: DiffFact;
}

/**
 * Up to `limit` facts for the headline card: from the items that need
 * attention (failing, then new), preferring a fact that moved since the
 * problem opened. One fact per item so the card is not one noisy item.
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
  for (const item of items) {
    const fact = item.facts.find((f) => f.changed) ?? item.facts.find((f) => f.now !== undefined);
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

/** `satelliteName` / `systemId` -> "Satellite name" / "System id": evidence field names read as labels. */
export function humanizeKey({ key }: { key: string }): string {
  const spaced = key
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return spaced.length === 0 ? key : spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
