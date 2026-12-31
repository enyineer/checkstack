import {
  CAPABILITY_LEVELS,
  capabilityLevelRank,
  resolveText,
  type CapabilityLevel,
  type PluginMetadata,
  type ProcedureWithMeta,
  type RouteDefinition,
  type Text,
  declaringPluginId,
} from "@checkstack/common";
import { z } from "zod";

/**
 * The welcome tour: short, per-person "what can I do here" chapters.
 *
 * A chapter is DATA owned by the plugin that owns the feature (like the AI
 * guidance): its text, the real pages it points at (`route`, `anchor`) and the
 * contract procedures that gate it. The tour packages never import a domain
 * package; plugins contribute chapters through `TourChaptersSlot` (frontend)
 * and `tourChapterExtensionPoint` (backend, for the assistant).
 *
 * Gates are CONTRACT PROCEDURES, never hand-written access rules. The browser
 * evaluates them with `accessApi.useUsableAccess` and the server with the same
 * `planUsableGate`, so both include the team path (team grants, creator grants,
 * system inheritance) exactly like the real UI.
 */


/** Qualified chapter id: `<pluginId>.<key>`, e.g. `incident.respond`. */
export const TourChapterIdSchema = z
  .string()
  .min(3)
  .max(120)
  .regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/, {
    message: "Chapter ids look like `<pluginId>.<key>` in lowercase kebab-case",
  });
export type TourChapterId = z.infer<typeof TourChapterIdSchema>;

export const TourLevelSchema = z.enum(CAPABILITY_LEVELS);

/** One step of a chapter. Text is in the user's words, never internals. */
export interface TourStepDef {
  /** Stable key inside the chapter (also keys the done-detection hook). */
  id: string;
  title: Text;
  /** One to three short sentences. */
  text: Text;
  /**
   * A `data-tour` id on a real element (see `tourAnchor`). The panel rings the
   * element when it is on the page; the step is still readable when it is not.
   */
  anchor?: string;
  /** The page "Open it" goes to. Routes without params only. */
  route?: RouteDefinition<never>;
  /**
   * Hides the step from people who cannot use this contract procedure (team
   * grants, creator grants and system inheritance included). Steps a plugin
   * contributes to a chapter it does not own (`defineTourStepContribution`)
   * always carry one, so each plugin's step follows its own access.
   */
  gate?: ProcedureWithMeta;
  /**
   * One thing the user can try right now. Shown only when the contract verdict
   * of `gate` (team-aware, via `useProcedureAccess`) allows it.
   */
  action?: {
    label: Text;
    gate: ProcedureWithMeta;
    /** Where it goes, built with `resolveRoute` (never a hard-coded path). */
    href: string;
  };
}

/** One contract procedure, or a list of which any one suffices. */
export type TourGate = ProcedureWithMeta | readonly ProcedureWithMeta[];

/** The procedures of a gate, as a list. */
export function gatesOf({ gate }: { gate: TourGate }): readonly ProcedureWithMeta[] {
  if (!gate) return [];
  return "~orpc" in gate ? [gate] : gate;
}

/** What a chapter says to people at one capability level. */
export interface TourLevelDef {
  level: CapabilityLevel;
  /**
   * The contract procedure whose usable verdict puts the person at this level
   * (e.g. a list procedure for `view`, the create procedure for `edit`). A
   * procedure with no access rule (personal features) is open to every
   * signed-in user. A list means "any of them": the chapter assembled from
   * contributed steps is usable when at least one step is.
   */
  gate: TourGate;
  /** One line for the card, in words of this audience. */
  promise: Text;
  /**
   * The steps this level ADDS. Levels are cumulative: a person at a higher
   * level sees the steps of every lower level too (a step with the same id as a
   * lower one replaces its text). The first level has 2 to 4 steps; each later
   * level adds 1 to 4 new ones.
   */
  steps: TourStepDef[];
}

export interface TourChapterDef {
  /** `<pluginId>.<key>` */
  id: TourChapterId;
  pluginId: string;
  label: Text;
  /** Default card line (levels may override it). */
  promise: Text;
  /** Lower first in lists and on the welcome card. */
  order: number;
  /**
   * Place the chapter directly AFTER this chapter, whatever `order` says. Use it
   * instead of guessing a number between two other plugins' orders. An anchor
   * that is not registered (plugin absent) is ignored.
   */
  after?: TourChapterId;
  /** Place the chapter directly BEFORE this chapter (see `after`). */
  before?: TourChapterId;
  /** Bump to re-offer a rewritten chapter as "updated". */
  version: number;
  /** Product version that introduced the chapter. */
  since: string;
  /** Ascending by level; the highest level the person can use is shown. */
  levels: TourLevelDef[];
  /**
   * Set on a platform chapter whose steps are contributed by the plugins that
   * own the features (`defineTourStepContribution`). `levels` is empty until
   * {@link resolveContributedChapters} assembles it from those steps.
   */
  contributed?: { level: CapabilityLevel; promise: Text };
  /**
   * Routes the chapter explains. `check:tour` requires every listed IA route to
   * be covered by a chapter (here or in a step) or exempted with a reason.
   */
  covers: RouteDefinition[];
}

/** A route deliberately outside every chapter, with the reason. */
export interface TourExemption {
  route: RouteDefinition;
  reason: string;
}

/**
 * A step a plugin adds to a chapter it does not own (the platform's "First
 * steps"). The step carries its own gate, so it appears exactly for the people
 * who can use that plugin's feature.
 */
export interface TourStepContribution {
  /** The chapter id the step joins. */
  chapter: TourChapterId;
  /** Lower first inside the chapter. */
  order: number;
  step: TourStepDef & { gate: ProcedureWithMeta };
}

declare const tourContributionBrand: unique symbol;

/**
 * What one plugin contributes. Build it ONLY with {@link defineTourContribution}
 * (the brand makes a raw `{ chapters, steps, exempt }` literal a type error), so
 * its shape can grow without breaking a contributor.
 */
export interface TourContribution {
  readonly [tourContributionBrand]: true;
  chapters: TourChapterDef[];
  /** Steps added to chapters owned by the platform or another plugin. */
  steps: TourStepContribution[];
  exempt: TourExemption[];
}

const KEY_PATTERN = /^[a-z][a-z0-9-]*$/;
const STEP_ID_PATTERN = /^[a-z][a-z0-9-]*$/;
const EM_DASH = "—";

/**
 * Define a chapter. Validates the shape so a mistake fails at module load (and
 * in the plugin's own test), not on a user's screen.
 */
export function defineTourChapter({
  plugin,
  id: localId,
  label,
  promise,
  order,
  after,
  before,
  version = 1,
  since,
  levels,
  covers = [],
}: {
  plugin: Pick<PluginMetadata, "pluginId">;
  /** Id within the plugin (kebab-case); the chapter id is `<pluginId>.<id>`. */
  id: string;
  label: Text;
  promise: Text;
  order: number;
  after?: TourChapterId;
  before?: TourChapterId;
  version?: number;
  since: string;
  levels: TourLevelDef[];
  covers?: RouteDefinition[];
}): TourChapterDef {
  const pluginId = declaringPluginId({ plugin, what: "defineTourChapter", args: { id: localId, levels } });
  if (!KEY_PATTERN.test(localId)) {
    throw new Error(`Tour chapter id "${localId}" must be lowercase kebab-case`);
  }
  const id = TourChapterIdSchema.parse(`${pluginId}.${localId}`);
  if (levels.length === 0) {
    throw new Error(`Tour chapter ${id} needs at least one level`);
  }
  const seenLevels = new Set<CapabilityLevel>();
  let previousRank = -1;
  for (const level of levels) {
    const rank = capabilityLevelRank({ level: level.level });
    if (seenLevels.has(level.level) || rank <= previousRank) {
      throw new Error(
        `Tour chapter ${id}: levels must be unique and ascending (view < operate < edit < admin)`,
      );
    }
    seenLevels.add(level.level);
    previousRank = rank;
    const first = seenLevels.size === 1;
    if (level.steps.length < (first ? 2 : 1) || level.steps.length > 4) {
      throw new Error(
        `Tour chapter ${id} (${level.level}): ${first ? "the first level has 2 to 4 steps" : "a level adds 1 to 4 steps"}, found ${level.steps.length}`,
      );
    }
    const gates = gatesOf({ gate: level.gate });
    if (gates.length === 0 || gates.some((gate) => !gate["~orpc"].meta.access)) {
      throw new Error(
        `Tour chapter ${id} (${level.level}): the gate is not a contract procedure`,
      );
    }
    const stepIds = new Set<string>();
    for (const step of level.steps) {
      if (!STEP_ID_PATTERN.test(step.id) || stepIds.has(step.id)) {
        throw new Error(
          `Tour chapter ${id} (${level.level}): step id "${step.id}" must be unique kebab-case`,
        );
      }
      stepIds.add(step.id);
      assertStepText({ chapterId: id, step, promise: level.promise });
      if (step.gate && !step.gate["~orpc"].meta.access) {
        throw new Error(
          `Tour chapter ${id}/${step.id}: the step gate is not a contract procedure`,
        );
      }
    }
  }
  const seenStepIds = new Set<string>();
  for (const [index, level] of levels.entries()) {
    const added = level.steps.filter((step) => !seenStepIds.has(step.id));
    if (index > 0 && added.length === 0) {
      throw new Error(
        `Tour chapter ${id} (${level.level}): a higher level must add at least one new step (levels are cumulative)`,
      );
    }
    for (const step of level.steps) seenStepIds.add(step.id);
  }
  if (seenStepIds.size > 8) {
    throw new Error(
      `Tour chapter ${id}: at most 8 steps across all levels, found ${seenStepIds.size}`,
    );
  }
  return {
    id,
    pluginId,
    label,
    promise,
    order,
    ...(after === undefined ? {} : { after }),
    ...(before === undefined ? {} : { before }),
    version,
    since,
    levels,
    covers,
  };
}

function assertStepText({
  chapterId,
  step,
  promise,
}: {
  chapterId: string;
  step: TourStepDef;
  promise: Text;
}): void {
  if (
    resolveText(step.text).includes(EM_DASH) ||
    resolveText(step.title).includes(EM_DASH) ||
    resolveText(promise).includes(EM_DASH)
  ) {
    throw new Error(`Tour chapter ${chapterId}: do not use em dashes in text`);
  }
}

/**
 * Define a chapter whose steps other plugins contribute. The platform owns the
 * chapter (id, label, order), so it survives any one plugin being disabled;
 * each plugin adds its own step with {@link defineTourStepContribution}.
 */
export function defineContributedTourChapter({
  plugin,
  id: localId,
  label,
  promise,
  levelPromise = promise,
  level = "edit",
  order,
  version = 1,
  since,
}: {
  plugin: Pick<PluginMetadata, "pluginId">;
  /** Id within the plugin (kebab-case); the chapter id is `<pluginId>.<id>`. */
  id: string;
  label: Text;
  promise: Text;
  /** The card line once the chapter is assembled (defaults to `promise`). */
  levelPromise?: Text;
  /** The level the assembled chapter is presented at. */
  level?: CapabilityLevel;
  order: number;
  version?: number;
  since: string;
}): TourChapterDef {
  const pluginId = declaringPluginId({ plugin, what: "defineContributedTourChapter", args: { id: localId } });
  if (!KEY_PATTERN.test(localId)) {
    throw new Error(`Tour chapter id "${localId}" must be lowercase kebab-case`);
  }
  const id = TourChapterIdSchema.parse(`${pluginId}.${localId}`);
  return {
    id,
    pluginId,
    label,
    promise,
    order,
    version,
    since,
    levels: [],
    covers: [],
    contributed: { level, promise: levelPromise },
  };
}

/** Define a step a plugin adds to a chapter it does not own. */
export function defineTourStepContribution({
  chapter,
  order,
  step,
}: {
  chapter: string;
  order: number;
  step: TourStepDef & { gate: ProcedureWithMeta };
}): TourStepContribution {
  const chapterId = TourChapterIdSchema.parse(chapter);
  if (!STEP_ID_PATTERN.test(step.id)) {
    throw new Error(
      `Tour step contribution ${chapterId}/${step.id}: the step id must be lowercase kebab-case`,
    );
  }
  if (!step.gate["~orpc"].meta.access) {
    throw new Error(
      `Tour step contribution ${chapterId}/${step.id}: the gate is not a contract procedure`,
    );
  }
  assertStepText({ chapterId, step, promise: "" });
  return { chapter: chapterId, order, step };
}

/**
 * Assemble every contributed chapter from the steps plugins added to it, in
 * `order`. A chapter with no steps (every contributing plugin absent) is
 * dropped. A step aimed at a chapter nobody defined is ignored here and
 * reported by `check:tour`. Pure, so the browser, the assistant's backend and
 * the CI guard all see the same chapters.
 */
export function resolveContributedChapters({
  chapters,
  steps,
}: {
  chapters: readonly TourChapterDef[];
  steps: readonly TourStepContribution[];
}): TourChapterDef[] {
  const resolved: TourChapterDef[] = [];
  for (const chapter of chapters) {
    if (!chapter.contributed) {
      resolved.push(chapter);
      continue;
    }
    const mine = steps
      .filter((contribution) => contribution.chapter === chapter.id)
      .toSorted(
        (a, b) => a.order - b.order || a.step.id.localeCompare(b.step.id),
      );
    if (mine.length === 0) continue;
    const ids = new Set<string>();
    for (const { step } of mine) {
      if (ids.has(step.id)) {
        throw new Error(
          `Tour chapter ${chapter.id}: step "${step.id}" is contributed twice`,
        );
      }
      ids.add(step.id);
    }
    resolved.push({
      ...chapter,
      levels: [
        {
          level: chapter.contributed.level,
          gate: mine.map((contribution) => contribution.step.gate),
          promise: chapter.contributed.promise,
          steps: mine.map((contribution) => contribution.step),
        },
      ],
    });
  }
  return resolved;
}

export function defineTourContribution({
  chapters = [],
  steps = [],
  exempt = [],
}: {
  chapters?: TourChapterDef[];
  steps?: TourStepContribution[];
  exempt?: TourExemption[];
}): TourContribution {
  const ids = new Set<string>();
  for (const chapter of chapters) {
    if (ids.has(chapter.id)) {
      throw new Error(`Duplicate tour chapter id ${chapter.id}`);
    }
    ids.add(chapter.id);
  }
  for (const exemption of exempt) {
    if (exemption.reason.trim().length < 10) {
      throw new Error(
        `Tour exemption for ${exemption.route.id} needs a real reason`,
      );
    }
  }
  return brandTourContribution({ chapters, steps, exempt });
}

/** Every route a chapter covers: its `covers` plus every step route. */
export function chapterRoutes({
  chapter,
}: {
  chapter: TourChapterDef;
}): RouteDefinition[] {
  const routes = [...chapter.covers];
  for (const level of chapter.levels) {
    for (const step of level.steps) {
      if (step.route) routes.push(step.route);
    }
  }
  return routes;
}

/*
 * Anchors the shell puts on its navigation are built with `navAnchor` from
 * `@checkstack/common`: `navAnchor(IaNodes.systems)` for a level-1 entry,
 * `navAnchor(fooRoutes.routes.list)` for a listed child page and
 * `navAnchor(fooSettingsPage)` for a page of the Settings navigation.
 */

/** The DOM attribute the highlight ring looks up. */
export const TOUR_ANCHOR_ATTRIBUTE = "data-tour";

/** @internal Brand a plain contribution; only the tour packages call this. */
export function brandTourContribution({
  chapters,
  steps,
  exempt,
}: {
  chapters: TourChapterDef[];
  steps: TourStepContribution[];
  exempt: TourExemption[];
}): TourContribution {
  return { chapters, steps, exempt } as unknown as TourContribution;
}

/**
 * Order chapters for display: by `order` then id, then each chapter that
 * declares `after` / `before` is moved next to its anchor. Anchors that are not
 * in the list are ignored; a cycle of anchors leaves the chapters where
 * `order` put them. Pure and stable, so every pod and the browser agree.
 */
export function orderChapters<T extends Pick<TourChapterDef, "id" | "order" | "after" | "before">>({
  chapters,
}: {
  chapters: readonly T[];
}): T[] {
  const sorted = [...chapters].toSorted(
    (a, b) => a.order - b.order || a.id.localeCompare(b.id),
  );
  const present = new Set(sorted.map((chapter) => chapter.id));
  const anchored = (chapter: T): boolean =>
    (chapter.after !== undefined && present.has(chapter.after)) ||
    (chapter.before !== undefined && present.has(chapter.before));
  const result = sorted.filter((chapter) => !anchored(chapter));
  const pending = sorted.filter((chapter) => anchored(chapter));
  // Place anchored chapters once their anchor is placed; stop when stuck (cycle).
  for (;;) {
    const index = pending.findIndex((chapter) =>
      result.some((other) => other.id === (chapter.after ?? chapter.before)),
    );
    if (index === -1) break;
    const [chapter] = pending.splice(index, 1);
    if (!chapter) break;
    const anchorIndex = result.findIndex(
      (other) => other.id === (chapter.after ?? chapter.before),
    );
    result.splice(chapter.after === undefined ? anchorIndex : anchorIndex + 1, 0, chapter);
  }
  return [...result, ...pending];
}
