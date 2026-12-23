import { Check } from "lucide-react";
import { Badge, Button, Subheading } from "@checkstack/ui";
import type { ChapterCardData } from "./view-types";

/**
 * Every chapter the person can use, new ones marked. Used by the tour panel's
 * overview and (compact) by the help menu.
 */
export function TourChapterListView({
  chapters,
  onOpen,
  heading,
}: {
  chapters: readonly ChapterCardData[];
  onOpen: (props: { chapterId: string }) => void;
  heading?: string;
}): React.ReactElement {
  if (chapters.length === 0) {
    return (
      <p className="px-4 py-6 text-sm text-muted-foreground">
        There is nothing to tour with your current access. Ask an administrator
        about your role or team if you expected more.
      </p>
    );
  }
  return (
    <section aria-label={heading ?? "Tour chapters"} className="p-3">
      {heading && (
        <Subheading variant="label" className="px-1 pb-2">
          {heading}
        </Subheading>
      )}
      <ul className="flex flex-col gap-2">
        {chapters.map((chapter) => (
          <li key={chapter.id}>
            <Button
              variant="secondary"
              onClick={() => onOpen({ chapterId: chapter.id })}
              className="h-auto w-full flex-col items-stretch gap-1 whitespace-normal p-3 text-left font-normal"
            >
              <span className="flex items-center gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {chapter.title}
                </span>
                {chapter.state === "new" && (
                  <Badge variant="outline">New</Badge>
                )}
                {chapter.state === "done" && (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Check className="size-3" aria-hidden />
                    Done
                  </span>
                )}
              </span>
              <span className="text-sm text-muted-foreground">
                {chapter.promise}
              </span>
              {chapter.viewOnly && (
                <span className="text-xs text-muted-foreground">
                  You can view
                </span>
              )}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
