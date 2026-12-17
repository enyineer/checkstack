import { Compass } from "lucide-react";
import {
  SectionCard,
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
} from "@checkstack/ui";
import type { ChapterCardData } from "./view-types";

/**
 * The first-sign-in card on Home. Never a modal and never blocks the page:
 * "Not now" tucks it into the help menu. Renders through the shared Home
 * section frame: a row per chapter, the two answers as footer actions.
 */
export function TourWelcomeCardView({
  chapters,
  onShow,
  onFullTour,
  onNotNow,
}: {
  chapters: readonly ChapterCardData[];
  onShow: (props: { chapterId: string }) => void;
  onFullTour: () => void;
  onNotNow: () => void;
}): React.ReactElement {
  return (
    <SectionCard
      title="Welcome to Checkstack"
      icon={<Compass />}
      footer={
        <>
          <SectionCardAction onClick={onNotNow}>Not now</SectionCardAction>
          <SectionCardAction onClick={onFullTour}>Take the full tour</SectionCardAction>
        </>
      }
    >
      <SectionCardMessage>
        These are the parts of Checkstack you can open with your access. Pick
        one to see where it lives. The tour stays in your account menu under
        Open the tour.
      </SectionCardMessage>
      <SectionCardList>
        {chapters.map((chapter) => (
          <SectionCardRow
            key={chapter.id}
            title={chapter.title}
            secondary={chapter.promise}
            actions={
              <SectionCardAction
                aria-label={`Show me: ${chapter.title}`}
                onClick={() => onShow({ chapterId: chapter.id })}
              >
                Show me
              </SectionCardAction>
            }
          />
        ))}
      </SectionCardList>
    </SectionCard>
  );
}
