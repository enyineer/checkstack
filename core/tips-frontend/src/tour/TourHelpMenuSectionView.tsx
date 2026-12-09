import { Compass } from "lucide-react";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@checkstack/ui";
import type { ChapterCardData } from "./view-types";

/**
 * "Tour: what you can do" in the Help menu: an entry for the whole tour and
 * one per chapter the person can use, new ones marked. Rendered inside the
 * user menu, so each item closes the menu.
 */
export function TourHelpMenuSectionView({
  chapters,
  onOpenAll,
  onOpenChapter,
}: {
  chapters: readonly ChapterCardData[];
  onOpenAll: () => void;
  onOpenChapter: (props: { chapterId: string }) => void;
}): React.ReactElement {
  const newCount = chapters.filter((chapter) => chapter.state === "new").length;
  return (
    <>
      <DropdownMenuLabel>Tour: what you can do</DropdownMenuLabel>
      <DropdownMenuItem
        className="col-span-full"
        icon={<Compass className="h-4 w-4" />}
        description={
          newCount > 0
            ? `${newCount} new for you`
            : "Short chapters for your access"
        }
        onClick={onOpenAll}
      >
        Open the tour
      </DropdownMenuItem>
      {chapters.length > 0 && (
        <div
          role="group"
          aria-label="Tour chapters"
          className="col-span-full max-h-48 overflow-y-auto"
        >
          {chapters.map((chapter) => (
            <DropdownMenuItem
              key={chapter.id}
              className="col-span-full"
              description={chapter.promise}
              onClick={() => onOpenChapter({ chapterId: chapter.id })}
            >
              {chapter.title}
              {chapter.state === "new" ? " (new)" : ""}
            </DropdownMenuItem>
          ))}
        </div>
      )}
      <DropdownMenuSeparator />
    </>
  );
}
