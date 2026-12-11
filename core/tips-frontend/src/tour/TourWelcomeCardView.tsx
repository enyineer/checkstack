import { Compass } from "lucide-react";
import { Button } from "@checkstack/ui";
import type { ChapterCardData } from "./view-types";

/**
 * The first-sign-in card on Home. Never a modal and never blocks the page:
 * "Not now" tucks it into the help menu.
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
    <section
      aria-labelledby="tour-welcome-title"
      className="rounded-lg border border-border bg-card p-[var(--d-pad)]"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface-inset text-muted-foreground"
        >
          <Compass className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id="tour-welcome-title"
            className="text-base font-bold text-foreground"
          >
            Welcome to Checkstack
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            These are the parts of Checkstack you can open with your access.
            Pick one to see where it lives. The tour stays in your account menu
            under Open the tour.
          </p>
        </div>
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {chapters.map((chapter) => (
          <li
            key={chapter.id}
            className="flex flex-col justify-between gap-3 rounded-md border border-border bg-surface p-3"
          >
            <div>
              <p className="text-sm font-semibold text-foreground">
                {chapter.title}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {chapter.promise}
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              className="self-start"
              onClick={() => onShow({ chapterId: chapter.id })}
              aria-label={`Show me: ${chapter.title}`}
            >
              Show me
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button size="sm" variant="primary" onClick={onFullTour}>
          Take the full tour
        </Button>
        <Button size="sm" variant="ghost" onClick={onNotNow}>
          Not now
        </Button>
      </div>
    </section>
  );
}
