import { Check } from "lucide-react";
import { Badge, Button, Disclosure, Subheading } from "@checkstack/ui";
import type { ChapterCardData } from "./view-types";

/** One chapter: its name, whether it is new or done, and what it shows. */
function ChapterCard({
  chapter,
  onOpen,
}: {
  chapter: ChapterCardData;
  onOpen: (props: { chapterId: string }) => void;
}): React.ReactElement {
  return (
    <li>
      <Button
        variant="secondary"
        data-chapter-id={chapter.id}
        onClick={() => onOpen({ chapterId: chapter.id })}
        className="h-auto w-full flex-col items-stretch gap-1 whitespace-normal p-3 text-left font-normal"
      >
        <span className="flex items-center gap-2">
          <span className="text-sm font-semibold text-foreground">
            {chapter.title}
          </span>
          {chapter.state === "new" && <Badge variant="outline">New</Badge>}
          {chapter.state === "done" && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Check className="size-3" aria-hidden />
              Done
            </span>
          )}
        </span>
        <span className="text-sm text-muted-foreground">{chapter.promise}</span>
        {chapter.viewOnly && (
          <span className="text-xs text-muted-foreground">You can view</span>
        )}
      </Button>
    </li>
  );
}

/**
 * The tour's overview: the chapters picked for this person first, every other
 * one folded under "All chapters", so the list starts short.
 */
export function TourChapterListView({
  chapters,
  more = [],
  moreOpen = false,
  onMoreOpenChange,
  onOpen,
  heading,
}: {
  /** Shown right away. */
  chapters: readonly ChapterCardData[];
  /** Folded under "All chapters". */
  more?: readonly ChapterCardData[];
  moreOpen?: boolean;
  onMoreOpenChange?: (open: boolean) => void;
  onOpen: (props: { chapterId: string }) => void;
  heading?: string;
}): React.ReactElement {
  if (chapters.length === 0) {
    return (
      <p className="px-4 py-6 text-sm text-foreground">
        There is nothing here you can open yet. Ask an admin to add you to a
        team.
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
          <ChapterCard key={chapter.id} chapter={chapter} onOpen={onOpen} />
        ))}
      </ul>
      {more.length > 0 && (
        <Disclosure
          label={`All chapters (${chapters.length + more.length})`}
          open={moreOpen}
          onOpenChange={onMoreOpenChange}
          className="mt-3"
        >
          <ul className="mt-2 flex flex-col gap-2">
            {more.map((chapter) => (
              <ChapterCard key={chapter.id} chapter={chapter} onOpen={onOpen} />
            ))}
          </ul>
        </Disclosure>
      )}
    </section>
  );
}
