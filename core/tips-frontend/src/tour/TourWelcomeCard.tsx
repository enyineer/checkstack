import { resolveText } from "@checkstack/common";
import { useMemo } from "react";
import { chapterPromise, pickWelcomeChapters } from "@checkstack/tips-common";
import type { HomeSectionContext } from "@checkstack/frontend-api";
import { CollapsedSectionRow, useAnyModalOpen } from "@checkstack/ui";
import { TourWelcomeCardView } from "./TourWelcomeCardView";
import { useTourActions } from "./useTourActions";
import { useTourModel } from "./useTourModel";

/**
 * The Home welcome card (a lower-band Home section): up to 6 chapters picked
 * for what this person can do. Shown until they answer it; never a modal.
 * While Home is red (`collapsed`) it folds to one line.
 */
export function TourWelcomeCard({
  collapsed = false,
  expand,
}: Partial<HomeSectionContext> = {}): React.ReactElement | null {
  const model = useTourModel();
  const actions = useTourActions({ model });
  const cards = useMemo(
    () =>
      pickWelcomeChapters({
        usable: model.usable.filter(
          ({ chapter }) => !model.completed.has(chapter.id),
        ),
      }).map(
        ({ chapter, level }) => ({
          id: chapter.id,
          title: resolveText(chapter.title),
          promise: chapterPromise({ chapter, level }),
          level,
          state: "new" as const,
        }),
      ),
    [model.usable, model.completed],
  );
  // First-run prompts come one at a time: the card waits while a modal (the
  // usage-sharing consent on a first sign-in) is open.
  const modalOpen = useAnyModalOpen();
  if (
    modalOpen ||
    !model.ready ||
    model.baselineTaken ||
    model.welcomeDismissed ||
    cards.length === 0
  ) {
    return null;
  }
  if (collapsed && expand) {
    return (
      <CollapsedSectionRow
        title="Welcome tour"
        summary={`${cards.length} ${cards.length === 1 ? "chapter" : "chapters"} to try`}
        onExpand={expand}
      />
    );
  }
  return (
    <div>
      <TourWelcomeCardView
        chapters={cards}
        onShow={({ chapterId }) => actions.open({ chapterId, keepWelcome: true })}
        onFullTour={() => actions.open()}
        onNotNow={actions.dismissWelcome}
      />
    </div>
  );
}
