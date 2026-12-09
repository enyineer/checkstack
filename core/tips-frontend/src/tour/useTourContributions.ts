import { useMemo } from "react";
import { useSlotExtensions } from "@checkstack/frontend-api";
import {
  TourChaptersSlot,
  resolveContributedChapters,
  sanitizeTourContribution,
  type TourChapterDef,
  type TourStepContribution,
  type TourChaptersMetadata,
} from "@checkstack/tips-common";

export interface TourContributions {
  /** Every contributed chapter, in display order. */
  chapters: TourChapterDef[];
  /** Done-detection hooks keyed `<chapterId>/<stepId>`. */
  stepDone: Record<string, (() => boolean | undefined) | undefined>;
}

/** The chapters every loaded plugin contributed to the tour. */
export function useTourContributions(): TourContributions {
  const extensions = useSlotExtensions(TourChaptersSlot);
  return useMemo(() => {
    const defined: TourChapterDef[] = [];
    const steps: TourStepContribution[] = [];
    const stepDone: TourContributions["stepDone"] = {};
    for (const extension of extensions) {
      const metadata: TourChaptersMetadata | undefined = extension.metadata;
      if (!metadata) continue;
      const safe = sanitizeTourContribution({
        contribution: metadata.contribution,
        source: extension.id,
      });
      defined.push(...safe.chapters);
      steps.push(...safe.steps);
      Object.assign(stepDone, metadata.stepDone);
    }
    const chapters = resolveContributedChapters({ chapters: defined, steps });
    chapters.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    return { chapters, stepDone };
  }, [extensions]);
}
