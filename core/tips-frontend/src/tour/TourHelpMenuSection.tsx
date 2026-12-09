import { useMemo } from "react";
import { TourHelpMenuSectionView } from "./TourHelpMenuSectionView";
import { useTourActions } from "./useTourActions";
import { useTourModel } from "./useTourModel";
import { chapterPromise } from "@checkstack/tips-common";

/** The Help menu's tour section for the signed-in person. */
export function TourHelpMenuSection(): React.ReactElement | null {
  const model = useTourModel();
  const actions = useTourActions({ model });
  const cards = useMemo(
    () =>
      model.usable.map(({ chapter, level }) => ({
        id: chapter.id,
        title: chapter.title,
        promise: chapterPromise({ chapter, level }),
        level,
        state: model.completed.has(chapter.id)
          ? ("done" as const)
          : (model.progress.get(chapter.id)?.state ?? ("new" as const)),
      })),
    [model.usable, model.progress, model.completed],
  );
  if (!model.authenticated || !model.ready) return null;
  return (
    <TourHelpMenuSectionView
      chapters={cards}
      onOpenAll={() => actions.open()}
      onOpenChapter={({ chapterId }) => actions.open({ chapterId })}
    />
  );
}
