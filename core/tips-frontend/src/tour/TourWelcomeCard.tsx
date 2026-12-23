import { resolveText } from "@checkstack/common";
import { useMemo } from "react";
import { chapterPromise, pickWelcomeChapters } from "@checkstack/tips-common";
import type { HomeSectionContext } from "@checkstack/frontend-api";
import { useAnyModalOpen } from "@checkstack/ui";
import { useGetStartedState } from "../home/HomeGetStartedSection";
import { TourWelcomeCardView } from "./TourWelcomeCardView";
import { useTourActions } from "./useTourActions";
import { useTourModel } from "./useTourModel";

/**
 * The Home welcome card (a lower-band Home section): up to 6 chapters picked
 * for what this person can do. Shown until they answer it; never a modal.
 * While Home is red (`collapsed`) it folds to its header; the header toggle unfolds it.
 */
export function TourWelcomeCard({
  collapsed = false,
  setCollapsed,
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
          title: resolveText(chapter.label),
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
  // One onboarding block on Home: the checklist wins and carries a tour link.
  const getStarted = useGetStartedState();
  if (
    modalOpen ||
    !getStarted.ready ||
    getStarted.view.visible ||
    !model.ready ||
    model.baselineTaken ||
    model.welcomeDismissed ||
    cards.length === 0
  ) {
    return null;
  }
  return (
    <div>
      <TourWelcomeCardView
        chapters={cards}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        onShow={({ chapterId }) => actions.open({ chapterId, keepWelcome: true })}
        onFullTour={() => actions.open()}
        onNotNow={actions.dismissWelcome}
      />
    </div>
  );
}
