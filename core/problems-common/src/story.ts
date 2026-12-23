import { z } from "zod";
import { StoredTextSchema, stableHash, type StoredText } from "@checkstack/common";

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

/** One measured value of an item. Stores only the CURRENT value; the "then" comes from the story at open. */
export const StoryFactSchema = z.object({
  /** What is measured ("Last sample age"). Facts of the same item are matched by `field.key`. */
  field: StoredTextSchema,
  /** The current value, already formatted ("786 s"). */
  value: z.string().max(STORY_LIMITS.factText),
  /** What it should be ("under 60 s"), when there is an expectation. */
  expected: z.string().max(STORY_LIMITS.factText).optional(),
});
export type StoryFact = z.infer<typeof StoryFactSchema>;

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
export type ProblemStoryInput = z.input<typeof ProblemStorySchema>;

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
  const capped: ProblemStoryInput = {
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
          value: cut({ text: fact.value, max: STORY_LIMITS.factText }),
          ...(fact.expected !== undefined && {
            expected: cut({ text: fact.expected, max: STORY_LIMITS.factText }),
          }),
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
  now?: string;
  /** The value when the problem opened (absent when it did not exist then). */
  before?: string;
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
  trend: StoryTrend;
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
    const earlier = thenByKey.get(factKey(fact));
    seen.add(factKey(fact));
    out.push({
      field: fact.field,
      now: fact.value,
      ...(earlier ? { before: earlier.value } : {}),
      ...(fact.expected === undefined ? {} : { expected: fact.expected }),
      changed: earlier !== undefined && earlier.value !== fact.value,
    });
  }
  for (const fact of atOpen?.facts ?? []) {
    if (seen.has(factKey(fact))) continue;
    out.push({
      field: fact.field,
      before: fact.value,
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
 * - `trend` compares how many items fail now with how many failed at open
 *   (more: worse, fewer: better, equal: same);
 * - a missing `atOpen` (old rows, no story at open) compares against nothing:
 *   no `new` / `recovered`, no `before`, trend `same`.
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
  let trend: StoryTrend = "same";
  if (atOpen) {
    if (failingNow > failingThen) trend = "worse";
    else if (failingNow < failingThen) trend = "better";
  }
  return { trend, groups, failingNow, failingThen, counts };
}
