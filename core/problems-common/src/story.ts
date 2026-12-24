import { z } from "zod";
import {
  MeasuredValueSchema,
  StoredTextSchema,
  measuredValueText,
  stableHash,
  type MeasuredValue,
  type StoredText,
} from "@checkstack/common";

/**
 * The problem "story": what a problem means in plain language, computed by the
 * OWNING kind's backend reporter and stored by the platform with the problem.
 * Notifications, AI tools and the page all read the same sentence.
 *
 * Every user-visible string is a {@link StoredText} (a message key plus its
 * English default and params), never a raw plugin id.
 */

/** Size caps, applied by the platform when a story is stored. */
export const STORY_LIMITS = {
  groups: 20,
  itemsPerGroup: 50,
  factsPerItem: 6,
  links: 10,
  /** Characters of a fact's value and of what it should be. */
  factText: 200,
  /** Characters of a group's or an item's id. */
  id: 200,
  /** Characters of a sentence, and of one value inside it (see `StoredTextSchema`). */
  sentence: 1000,
  sentenceParam: 500,
} as const;

/** The current state of one finding item, as reported by the source. */
export const StoryItemStateSchema = z.enum(["failing", "ok"]);
export type StoryItemState = z.infer<typeof StoryItemStateSchema>;

/** How the page shows an item once it is compared with the story at open. */
export const FindingStateSchema = z.enum(["failing", "new", "recovered", "ok"]);
export type FindingState = z.infer<typeof FindingStateSchema>;

export const StoryTrendSchema = z.enum(["worse", "same", "better"]);
export type StoryTrend = z.infer<typeof StoryTrendSchema>;

/** Which direction of a measured value is bad news ("Waiting jobs": higher). */
export const WorseWhenSchema = z.enum(["higher", "lower"]);
export type WorseWhen = z.infer<typeof WorseWhenSchema>;

/**
 * The value a reporter sends for a fact. Send a {@link MeasuredValue}: a time
 * then follows the viewer's clock, and a number can be compared with the one at
 * open. Plain text is for values that have no measure (an error code, a name).
 */
export type FactValue = MeasuredValue | string;

/** One measured value of an item. Stores only the CURRENT value; the "then" comes from the story at open. */
export const StoryFactSchema = z.object({
  /** What is measured ("Last sample age"). Facts of the same item are matched by `field.key`. */
  field: StoredTextSchema,
  /** The current value as text ("5 jobs"). */
  value: z.string().max(STORY_LIMITS.factText),
  /** The same value with its type, when it has a measure. Show this one if it is there. */
  measured: MeasuredValueSchema.optional(),
  /** What it should be ("under 60 s"), when there is an expectation. */
  expected: z.string().max(STORY_LIMITS.factText).optional(),
  /**
   * The direction that means the problem got worse. Only facts that have it
   * decide the trend, so leave it out when neither direction is worse.
   */
  worseWhen: WorseWhenSchema.optional(),
});
export type StoryFact = z.infer<typeof StoryFactSchema>;

/** A fact as a reporter sends it: one value, typed when it has a measure. */
export type StoryFactInput = Omit<StoryFact, "value" | "measured"> & { value: FactValue };

/** The value of a stored fact to show and to compare: typed, or the text of an old story. */
export function storyFactValue({ value, measured }: StoryFact): FactValue {
  return measured ?? value;
}

export const FindingItemSchema = z.object({
  /** Stable across reports of the same problem (so open and now can be matched). */
  id: z.string().min(1).max(STORY_LIMITS.id),
  label: StoredTextSchema,
  /** Where it belongs ("on the Centrifugo stream"). */
  context: StoredTextSchema.optional(),
  state: StoryItemStateSchema,
  facts: z.array(StoryFactSchema).max(STORY_LIMITS.factsPerItem),
});
export type FindingItem = z.infer<typeof FindingItemSchema>;

export const FindingGroupSchema = z.object({
  /** Stable across reports of the same problem. */
  id: z.string().min(1).max(STORY_LIMITS.id),
  /** The shared symptom ("stopped receiving samples"). */
  symptom: StoredTextSchema,
  items: z.array(FindingItemSchema).max(STORY_LIMITS.itemsPerGroup),
});
export type FindingGroup = z.infer<typeof FindingGroupSchema>;

/**
 * Where to look: a link to a thing, resolved at page load by the plugin that
 * OWNS `namespace` (its current name, its href, and whether the viewer may read
 * it). Nothing resolvable is stored, so a rename or a revoked grant is always
 * respected and an unreadable link is hidden.
 */
export const StoryLinkSchema = z.object({
  /** The resolver registration of the owning plugin ("healthcheck"). */
  namespace: z.string().min(1).max(100),
  /** What kind of link within the namespace ("check", "stream"). */
  kindId: z.string().min(1).max(100),
  /** The name when the story was written (shown if the owner cannot name it). */
  label: StoredTextSchema,
  resourceType: z.string().min(1).max(200),
  resourceId: z.string().min(1).max(200),
  /**
   * `subject`: what the problem is about (a header chip). `primary`: the next
   * step ("Open check"; at most one is used). `related`: more places to look.
   */
  role: z.enum(["subject", "primary", "related"]).default("related"),
});
export type StoryLink = z.infer<typeof StoryLinkSchema>;
export type StoryLinkInput = z.input<typeof StoryLinkSchema>;

export const ProblemStorySchema = z.object({
  headline: StoredTextSchema,
  /** Set by the platform (see {@link diffStories}); a reporter does not send it. */
  trend: StoryTrendSchema.optional(),
  findings: z.array(FindingGroupSchema).max(STORY_LIMITS.groups),
  links: z.array(StoryLinkSchema).max(STORY_LIMITS.links),
});
export type ProblemStory = z.output<typeof ProblemStorySchema>;
/** An item as a reporter sends it. */
export type FindingItemInput = Omit<FindingItem, "facts"> & { facts: StoryFactInput[] };

/** A group as a reporter sends it. */
export type FindingGroupInput = Omit<FindingGroup, "items"> & { items: FindingItemInput[] };

/** A story as a reporter sends it; {@link normalizeStory} makes the stored one. */
export type ProblemStoryInput = Omit<z.input<typeof ProblemStorySchema>, "findings"> & {
  findings: FindingGroupInput[];
};

/** Cut a text to `max` characters, with an ellipsis, never inside a surrogate pair. */
function cut({ text, max }: { text: string; max: number }): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  return `${/[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head}…`;
}

function cutStoredText(text: StoredText): StoredText {
  return {
    ...text,
    default: cut({ text: text.default, max: STORY_LIMITS.sentence }),
    ...(text.params && {
      params: Object.fromEntries(
        Object.entries(text.params).map(([name, value]) => [
          name,
          typeof value === "string" ? cut({ text: value, max: STORY_LIMITS.sentenceParam }) : value,
        ]),
      ),
    }),
  };
}

/** The stored form of a value: always its text, and its type when it has a measure. */
function storedValue(value: FactValue): Pick<StoryFact, "value" | "measured"> {
  return {
    value: cut({ text: measuredValueText({ value }), max: STORY_LIMITS.factText }),
    ...(typeof value !== "string" && value.type !== "text" && { measured: value }),
  };
}

/** A too long id keeps its start and ends in a hash of the whole, so it stays stable and unique. */
function shortId(id: string): string {
  if (id.length <= STORY_LIMITS.id) return id;
  const suffix = `~${stableHash({ text: id })}`;
  return id.slice(0, STORY_LIMITS.id - suffix.length) + suffix;
}

/**
 * Cut a story to the size caps, then validate its shape and the unique ids. A
 * long text (an error message, a URL) is normal input and is shortened. Throws
 * a readable error for a malformed story (a bug in the kind).
 */
export function normalizeStory({ story }: { story: ProblemStoryInput }): ProblemStory {
  const capped: z.input<typeof ProblemStorySchema> = {
    ...story,
    headline: cutStoredText(story.headline),
    findings: story.findings.slice(0, STORY_LIMITS.groups).map((group) => ({
      ...group,
      id: shortId(group.id),
      symptom: cutStoredText(group.symptom),
      items: group.items.slice(0, STORY_LIMITS.itemsPerGroup).map((item) => ({
        ...item,
        id: shortId(item.id),
        label: cutStoredText(item.label),
        ...(item.context && { context: cutStoredText(item.context) }),
        facts: item.facts.slice(0, STORY_LIMITS.factsPerItem).map((fact) => ({
          field: cutStoredText(fact.field),
          ...storedValue(fact.value),
          ...(fact.expected !== undefined && {
            expected: cut({ text: fact.expected, max: STORY_LIMITS.factText }),
          }),
          ...(fact.worseWhen && { worseWhen: fact.worseWhen }),
        })),
      })),
    })),
    links: story.links
      .slice(0, STORY_LIMITS.links)
      .map((link) => ({ ...link, label: cutStoredText(link.label) })),
  };
  const parsed = ProblemStorySchema.parse(capped);
  const groupIds = new Set<string>();
  for (const group of parsed.findings) {
    if (groupIds.has(group.id)) throw new Error(`Story has two finding groups with the id "${group.id}"`);
    groupIds.add(group.id);
    const itemIds = new Set<string>();
    for (const item of group.items) {
      if (itemIds.has(item.id)) {
        throw new Error(`Story group "${group.id}" has two items with the id "${item.id}"`);
      }
      itemIds.add(item.id);
    }
  }
  return parsed;
}

/**
 * The story of a problem that has none (rows written before stories, kinds
 * that do not send one): the summary (or the title) as the headline, no
 * findings. Never contains an id.
 */
export function defaultProblemStory({
  title,
  summary,
}: {
  title: string;
  summary: string | null;
}): ProblemStory {
  const text = summary && summary.trim().length > 0 ? summary : title;
  return {
    headline: {
      key: "problems.story.default-headline",
      default: cut({ text, max: STORY_LIMITS.sentence }),
    },
    findings: [],
    links: [],
  };
}

/** True when the story has at least one finding item to show. */
export function storyHasFindings({ story }: { story: ProblemStory | null | undefined }): boolean {
  return (story?.findings ?? []).some((group) => group.items.length > 0);
}

// ─── diffStories ────────────────────────────────────────────────────────────

export interface DiffFact {
  field: StoredText;
  /** The value now (absent when the item is gone). */
  now?: FactValue;
  /** The value when the problem opened (absent when it did not exist then). */
  before?: FactValue;
  expected?: string;
  /** `before` and `now` both exist and differ: show "before -> now". */
  changed: boolean;
}

export interface DiffItem {
  id: string;
  label: StoredText;
  context?: StoredText;
  state: FindingState;
  facts: DiffFact[];
}

export interface DiffGroup {
  id: string;
  symptom: StoredText;
  items: DiffItem[];
  counts: Record<FindingState, number>;
}

export interface StoryDiff {
  /** Absent when nothing measured says whether it got worse or better. */
  trend?: StoryTrend;
  groups: DiffGroup[];
  /** Items that fail now (`failing` and `new`). */
  failingNow: number;
  /** Items that failed when the problem opened. */
  failingThen: number;
  counts: Record<FindingState, number>;
}

function emptyCounts(): Record<FindingState, number> {
  return { failing: 0, new: 0, recovered: 0, ok: 0 };
}

function factKey(fact: { field: StoredText }): string {
  return fact.field.key;
}

function itemState({
  before,
  now,
}: {
  before: StoryItemState | undefined;
  now: StoryItemState | undefined;
}): FindingState {
  const failedThen = before === "failing";
  const failsNow = now === "failing";
  if (failsNow) return failedThen ? "failing" : "new";
  return failedThen ? "recovered" : "ok";
}

/** The number a value is compared by; undefined for text and for old, untyped values. */
function comparable(value: FactValue): { kind: string; at: number } | undefined {
  if (typeof value === "string" || value.type === "text") return undefined;
  if (value.type === "time") return { kind: "time", at: Date.parse(value.at) };
  if (value.type === "duration") return { kind: "duration", at: value.ms };
  return { kind: `number:${value.unit ?? ""}`, at: value.value };
}

function sameValue({ a, b }: { a: FactValue; b: FactValue }): boolean {
  if (typeof a === "string" || typeof b === "string") return a === b;
  if (a.type === "text" && b.type === "text") return a.text === b.text;
  const left = comparable(a);
  const right = comparable(b);
  return left !== undefined && left.kind === right?.kind && left.at === right.at;
}

/** How one fact moved, or undefined when it says nothing about better or worse. */
function factTrend({
  before,
  now,
}: {
  before: StoryFact | undefined;
  now: StoryFact;
}): StoryTrend | undefined {
  if (!before || !now.worseWhen) return undefined;
  const then = comparable(storyFactValue(before));
  const current = comparable(storyFactValue(now));
  if (!then || !current || then.kind !== current.kind) return undefined;
  if (current.at === then.at) return "same";
  return current.at > then.at === (now.worseWhen === "higher") ? "worse" : "better";
}

/** The trend all moving facts agree on; undefined when they disagree or none is known. */
function combinedTrend(trends: readonly StoryTrend[]): StoryTrend | undefined {
  if (trends.length === 0) return undefined;
  const moved = new Set(trends.filter((trend) => trend !== "same"));
  if (moved.size === 0) return "same";
  return moved.size === 1 ? [...moved][0] : undefined;
}

function diffFacts({
  atOpen,
  later,
}: {
  atOpen: FindingItem | undefined;
  later: FindingItem | undefined;
}): DiffFact[] {
  const thenByKey = new Map((atOpen?.facts ?? []).map((fact) => [factKey(fact), fact]));
  const out: DiffFact[] = [];
  const seen = new Set<string>();
  for (const fact of later?.facts ?? []) {
    const value = storyFactValue(fact);
    const earlier = thenByKey.get(factKey(fact));
    seen.add(factKey(fact));
    out.push({
      field: fact.field,
      now: value,
      ...(earlier ? { before: storyFactValue(earlier) } : {}),
      ...(fact.expected === undefined ? {} : { expected: fact.expected }),
      changed: earlier !== undefined && !sameValue({ a: storyFactValue(earlier), b: value }),
    });
  }
  for (const fact of atOpen?.facts ?? []) {
    if (seen.has(factKey(fact))) continue;
    out.push({
      field: fact.field,
      before: storyFactValue(fact),
      ...(fact.expected === undefined ? {} : { expected: fact.expected }),
      changed: false,
    });
  }
  return out;
}

/**
 * Compare the story when the problem opened with a later one (the latest while
 * it is open, the closing one afterwards). Pure and total:
 *
 * - an item failing at both moments is `failing`; failing now only is `new`;
 *   failing at open only (or gone) is `recovered`; never failing is `ok`;
 * - `before -> now` per fact comes from matching facts by `field.key`;
 * - `trend` compares how many items fail now with how many failed at open (more:
 *   worse, fewer: better). When the same items still fail, the values that carry
 *   `worseWhen` decide. It is absent when nothing measured can tell, so a page
 *   never claims "unchanged" about a number that grew;
 * - a missing `atOpen` (old rows, no story at open) compares against nothing:
 *   no `new` / `recovered`, no `before`, no trend.
 */
export function diffStories({
  atOpen,
  later,
}: {
  atOpen: ProblemStory | null | undefined;
  later: ProblemStory;
}): StoryDiff {
  const openGroups = new Map((atOpen?.findings ?? []).map((group) => [group.id, group]));
  const laterGroups = new Map(later.findings.map((group) => [group.id, group]));
  const groupIds = [
    ...later.findings.map((group) => group.id),
    ...(atOpen?.findings ?? []).map((group) => group.id).filter((id) => !laterGroups.has(id)),
  ];
  const counts = emptyCounts();
  let failingThen = 0;
  const factTrends: StoryTrend[] = [];
  const groups: DiffGroup[] = groupIds.map((groupId) => {
    const openGroup = openGroups.get(groupId);
    const laterGroup = laterGroups.get(groupId);
    const openItems = new Map((openGroup?.items ?? []).map((item) => [item.id, item]));
    const laterItems = new Map((laterGroup?.items ?? []).map((item) => [item.id, item]));
    const itemIds = [
      ...(laterGroup?.items ?? []).map((item) => item.id),
      ...(openGroup?.items ?? []).map((item) => item.id).filter((id) => !laterItems.has(id)),
    ];
    const groupCounts = emptyCounts();
    const items: DiffItem[] = itemIds.map((itemId) => {
      const open = openItems.get(itemId);
      const now = laterItems.get(itemId);
      // Without a story at open there is nothing to compare against.
      const state = atOpen
        ? itemState({ before: open?.state, now: now?.state })
        : (now?.state === "failing" ? "failing" : "ok");
      if (open?.state === "failing") failingThen += 1;
      if (atOpen && state === "failing" && open && now) {
        const thenByKey = new Map(open.facts.map((fact) => [factKey(fact), fact]));
        for (const fact of now.facts) {
          const moved = factTrend({ before: thenByKey.get(factKey(fact)), now: fact });
          if (moved) factTrends.push(moved);
        }
      }
      groupCounts[state] += 1;
      counts[state] += 1;
      const source = now ?? open!;
      return {
        id: itemId,
        label: source.label,
        ...(source.context ? { context: source.context } : {}),
        state,
        facts: diffFacts({ atOpen: open, later: now }),
      };
    });
    return {
      id: groupId,
      symptom: (laterGroup ?? openGroup)!.symptom,
      items,
      counts: groupCounts,
    };
  });
  const failingNow = counts.failing + counts.new;
  let trend: StoryTrend | undefined;
  if (atOpen) {
    if (failingNow > failingThen) trend = "worse";
    else if (failingNow < failingThen) trend = "better";
    // One recovered while another one started: neither better nor the same.
    else if (counts.new === 0) trend = combinedTrend(factTrends);
  }
  return { ...(trend && { trend }), groups, failingNow, failingThen, counts };
}
