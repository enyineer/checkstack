import {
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
 */
export interface TourRegistry {
  register(contribution: TourContribution): void;
  chapters(): TourChapterDef[];
  get(chapterId: string): TourChapterDef | undefined;
}

export function createTourRegistry(): TourRegistry {
  const defined = new Map<string, TourChapterDef>();
  const steps: TourStepContribution[] = [];
  const chapters = (): TourChapterDef[] =>
    resolveContributedChapters({ chapters: [...defined.values()], steps }).toSorted(
      (a, b) => a.order - b.order || a.id.localeCompare(b.id),
    );
  return {
    register(raw) {
      const contribution = sanitizeTourContribution({
        contribution: raw,
        source: "backend registration",
      });
      for (const chapter of contribution.chapters) {
        if (defined.has(chapter.id)) {
          throw new Error(`Tour chapter ${chapter.id} is already registered`);
        }
        defined.set(chapter.id, chapter);
      }
      steps.push(...contribution.steps);
    },
    chapters,
    get: (chapterId) => chapters().find((chapter) => chapter.id === chapterId),
  };
}
