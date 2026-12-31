import { createOwnedList, createOwnedRegistry } from "@checkstack/backend-api";
import {
  orderChapters,
  resolveContributedChapters,
  sanitizeTourContribution,
  type TourChapterDef,
  type TourContribution,
  type TourStepContribution,
} from "@checkstack/tips-common";

/**
 * Static registry of the chapters contributed at boot. Built identically on
 * every pod from code, never written at runtime, so it is not state.
 *
 * Steps that plugins add to a chapter they do not own are kept apart and
 * assembled on read, so plugin load order never matters and a chapter whose
 * contributing plugins are all absent simply does not exist.
 *
 * Chapter ids are built qualified (`<pluginId>.<key>`) by `defineTourChapter`
 * in the owner's `*-common`, so the registry verifies the id against the
 * contributing plugin ("verify"): a plugin cannot define a chapter in another
 * plugin's namespace. A duplicate chapter throws naming both plugins, and an
 * uninstalled plugin's chapters and steps leave with it.
 */
export interface TourRegistry {
  register(args: {
    /** The contributing plugin. */
    owner: { pluginId: string };
    contribution: TourContribution;
    /**
     * Extra namespaces `owner` may define chapters in. Only for the platform
     * registering a chapter on behalf of a plugin it cannot depend on (the auth
     * chapter would make a package cycle).
     */
    allowedNamespaces?: readonly string[];
  }): void;
  chapters(): TourChapterDef[];
  get(chapterId: string): TourChapterDef | undefined;
}

export function createTourRegistry(): TourRegistry {
  const defined = createOwnedRegistry<TourChapterDef>({
    name: "tips.tourChapter",
    idMode: "verify",
  });
  // A step names the chapter it joins, not an id of its own: an owner list.
  const steps = createOwnedList<TourStepContribution>({ name: "tips.tourStep" });
  const chapters = (): TourChapterDef[] =>
    orderChapters({
      chapters: resolveContributedChapters({
        chapters: defined.list(),
        steps: steps.list(),
      }),
    });
  return {
    register({ owner, contribution: raw, allowedNamespaces }) {
      const contribution = sanitizeTourContribution({
        contribution: raw,
        source: "backend registration",
      });
      for (const chapter of contribution.chapters) {
        defined.register({ owner, definition: chapter, allowedNamespaces });
      }
      for (const step of contribution.steps) {
        steps.add({ owner, item: step });
      }
    },
    chapters,
    get: (chapterId) => chapters().find((chapter) => chapter.id === chapterId),
  };
}
