import {
  capabilityLevelRank,
  resolveText,
  type CapabilityLevel,
} from "@checkstack/common";
import { FIRST_STEPS_CHAPTER_ID } from "./first-steps";
import type { TourChapterDef, TourLevelDef, TourStepDef } from "./tour";

/** "Later" snoozes a prompt for this many days. */
export const TOUR_SNOOZE_DAYS = 3;
/**
 * The welcome card shows at most this many chapters. There is no minimum: a
 * person who can use fewer chapters sees only those (never padding they cannot
 * act on).
 */
export const WELCOME_MAX_CHAPTERS = 6;

/**
 * Chapter ids that were renamed. An old link (`?chapter=anomaly.first-steps`)
 * still opens the chapter; stored progress was migrated by the tips backend.
 */
export const TOUR_CHAPTER_ALIASES: Readonly<Record<string, string>> = {
  "anomaly.first-steps": FIRST_STEPS_CHAPTER_ID,
};

/** The current id of a chapter id that may be an old alias. */
export function canonicalChapterId({ chapterId }: { chapterId: string }): string {
  return TOUR_CHAPTER_ALIASES[chapterId] ?? chapterId;
}

/**
 * Local tip ids (under the `tips` plugin) the tour stores in the ordinary tip
 * dismissal table, so there is ONE dismissal model and "Show tips again"
 * restores them.
 */
export const TOUR_WELCOME_TIP_LOCAL_ID = "tour.welcome";
export function tourMuteTipLocalId({ chapterId }: { chapterId: string }): string {
  return `tour.mute.${chapterId}`;
}

/** The URL param the shell uses for the open right panel. */
export const TOUR_PANEL_PARAM = "panel";
export const TOUR_PANEL_ID = "tour";
export const TOUR_CHAPTER_PARAM = "chapter";

/** Link that opens the tour panel (optionally at a chapter) on the current page. */
export function buildTourSearch({
  chapterId,
}: {
  chapterId?: string;
}): string {
  const params = new URLSearchParams({ [TOUR_PANEL_PARAM]: TOUR_PANEL_ID });
  if (chapterId) params.set(TOUR_CHAPTER_PARAM, chapterId);
  return `?${params.toString()}`;
}

export type TourLevelVerdicts = Partial<Record<CapabilityLevel, boolean>>;

/**
 * The highest level whose gate passes, or `undefined` when the person cannot
 * use the chapter at all. A higher level implies the lower ones, so a person
 * who can edit also reads the view text only if no edit text exists.
 */
export function highestUsableLevel({
  chapter,
  verdicts,
}: {
  chapter: TourChapterDef;
  verdicts: TourLevelVerdicts;
}): CapabilityLevel | undefined {
  let best: TourLevelDef | undefined;
  for (const level of chapter.levels) {
    if (verdicts[level.level] === true) best = level;
  }
  return best?.level;
}

export function levelDefFor({
  chapter,
  level,
}: {
  chapter: TourChapterDef;
  level: CapabilityLevel;
}): TourLevelDef | undefined {
  return chapter.levels.find((candidate) => candidate.level === level);
}

/** A step of a chapter at some level, and the level that introduced it. */
export interface TourStepAtLevel {
  step: TourStepDef;
  from: CapabilityLevel;
}

/**
 * The steps a person at `level` sees: the steps of every defined level up to
 * theirs, in order. A later level's step with the same id replaces the earlier
 * text in place. Higher levels therefore ADD to the chapter's core purpose, and
 * never replace it.
 */
export function stepsAtLevel({
  chapter,
  level,
}: {
  chapter: TourChapterDef;
  level: CapabilityLevel;
}): TourStepAtLevel[] {
  const limit = capabilityLevelRank({ level });
  const result: TourStepAtLevel[] = [];
  for (const def of chapter.levels) {
    if (capabilityLevelRank({ level: def.level }) > limit) continue;
    for (const step of def.steps) {
      const at = result.findIndex((entry) => entry.step.id === step.id);
      if (at === -1) result.push({ step, from: def.level });
      else result[at] = { step, from: def.level };
    }
  }
  return result;
}

/**
 * True when the person can only read a chapter that has more to offer people
 * with more access. The one case a badge is worth showing.
 */
export function isViewOnly({
  chapter,
  level,
}: {
  chapter: TourChapterDef;
  level: CapabilityLevel;
}): boolean {
  return (
    level === "view" &&
    chapter.levels.some(
      (def) => capabilityLevelRank({ level: def.level }) > capabilityLevelRank({ level }),
    )
  );
}

/** What the card shows: the chosen level's promise, else the chapter's. */
export function chapterPromise({
  chapter,
  level,
}: {
  chapter: TourChapterDef;
  level: CapabilityLevel;
}): string {
  return resolveText(
    levelDefFor({ chapter, level })?.promise ?? chapter.promise,
  );
}

export interface UsableChapter {
  chapter: TourChapterDef;
  level: CapabilityLevel;
}

/**
 * Choose up to 6 chapters for the welcome card. "First steps" leads when the
 * person can use it; the rest follow chapter order, preferring chapters where
 * the person can do more than view (they have something to act on).
 */
export function pickWelcomeChapters({
  usable,
}: {
  usable: readonly UsableChapter[];
}): UsableChapter[] {
  const sorted = [...usable].toSorted((a, b) => {
    const first =
      Number(b.chapter.id === FIRST_STEPS_CHAPTER_ID) -
      Number(a.chapter.id === FIRST_STEPS_CHAPTER_ID);
    if (first !== 0) return first;
    const power =
      capabilityLevelRank({ level: b.level }) -
      capabilityLevelRank({ level: a.level });
    if (power !== 0) return power;
    return a.chapter.order - b.chapter.order;
  });
  const picked = sorted.slice(0, WELCOME_MAX_CHAPTERS);
  return picked.toSorted((a, b) => {
    const first =
      Number(b.chapter.id === FIRST_STEPS_CHAPTER_ID) -
      Number(a.chapter.id === FIRST_STEPS_CHAPTER_ID);
    return first === 0 ? a.chapter.order - b.chapter.order : first;
  });
}

/** What the server remembers per chapter for one person. */
export interface TourProgressRecord {
  chapterId: string;
  state: "offered" | "seen" | "done";
  /** The chapter version the person last saw or acknowledged. */
  seenVersion: number;
  /** The level the person could use when they last saw or acknowledged it. */
  usableLevel: CapabilityLevel | null;
  snoozedUntil: Date | null;
}

export type NewForYouReason = "new-chapter" | "gained-access" | "updated";

export interface NewForYouItem {
  chapterId: string;
  level: CapabilityLevel;
  reason: NewForYouReason;
}

/**
 * Which chapters are "new for you": usable now, not muted or snoozed, and
 * either never offered, usable at a higher level than last acknowledged (a team
 * or role change), or rewritten since the person last saw them.
 *
 * Nothing is "new" before the welcome baseline exists: a first sign-in gets the
 * welcome card, not a stack of prompts.
 */
export function computeNewForYou({
  usable,
  progress,
  muted,
  baselineTaken,
  now,
}: {
  usable: readonly UsableChapter[];
  progress: ReadonlyMap<string, TourProgressRecord>;
  muted: ReadonlySet<string>;
  baselineTaken: boolean;
  now: Date;
}): NewForYouItem[] {
  if (!baselineTaken) return [];
  const items: NewForYouItem[] = [];
  for (const { chapter, level } of usable) {
    if (muted.has(chapter.id)) continue;
    const record = progress.get(chapter.id);
    if (record?.snoozedUntil && record.snoozedUntil.getTime() > now.getTime()) {
      continue;
    }
    if (!record) {
      items.push({ chapterId: chapter.id, level, reason: "new-chapter" });
      continue;
    }
    // A row without a level exists only because the person snoozed a chapter
    // they were never shown: it is still new to them.
    if (record.usableLevel === null) {
      items.push({ chapterId: chapter.id, level, reason: "new-chapter" });
      continue;
    }
    if (
      capabilityLevelRank({ level }) >
      capabilityLevelRank({ level: record.usableLevel })
    ) {
      items.push({ chapterId: chapter.id, level, reason: "gained-access" });
      continue;
    }
    if (chapter.version > record.seenVersion) {
      items.push({ chapterId: chapter.id, level, reason: "updated" });
    }
  }
  return items.toSorted((a, b) => a.chapterId.localeCompare(b.chapterId));
}

/** Snooze end for "Later". */
export function snoozeUntil({ now }: { now: Date }): Date {
  return new Date(now.getTime() + TOUR_SNOOZE_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * A short stable hash of what the person can do: their teams, the resource
 * types their team roles reach at each level, and every usable chapter at its
 * level and version. It changes when a membership, a role or a chapter changes,
 * so "something changed for you" is one string compare.
 */
export function accessFingerprint({
  teamIds,
  accessibleTypes,
  usable,
}: {
  teamIds: readonly string[];
  accessibleTypes: Partial<Record<"read" | "operate" | "manage", readonly string[]>>;
  usable: readonly UsableChapter[];
}): string {
  const parts = [
    `teams:${[...teamIds].toSorted().join(",")}`,
    ...(["read", "operate", "manage"] as const).map(
      (action) =>
        `${action}:${[...(accessibleTypes[action] ?? [])].toSorted().join(",")}`,
    ),
    ...usable
      .map(({ chapter, level }) => `${chapter.id}@${level}#${chapter.version}`)
      .toSorted(),
  ];
  return fnv1a({ text: parts.join("|") });
}

function fnv1a({ text }: { text: string }): string {
  let hash = 0x81_1C_9D_C5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.codePointAt(index) ?? 0;
    hash = Math.imul(hash, 0x01_00_01_93);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
