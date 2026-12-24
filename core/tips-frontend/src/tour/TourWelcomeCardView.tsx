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
  collapsed,
  onCollapsedChange,
}: {
  chapters: readonly ChapterCardData[];
  /** Fold the card to its header (Home's red state). Needs `onCollapsedChange`. */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  onShow: (props: { chapterId: string }) => void;
  onFullTour: () => void;
  onNotNow: () => void;
}): React.ReactElement {
  return (
    <SectionCard
      title="Get to know Checkstack"
      collapsible={onCollapsedChange !== undefined}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      summary={`${chapters.length} suggested ${chapters.length === 1 ? "chapter" : "chapters"}`}
      footer={
        <>
          <SectionCardAction onClick={onNotNow}>Not now</SectionCardAction>
          <SectionCardAction onClick={onFullTour}>Take the tour</SectionCardAction>
        </>
      }
    >
      <SectionCardMessage>
        Pick what you want to see first. You find the tour in your account menu
        any time.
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
