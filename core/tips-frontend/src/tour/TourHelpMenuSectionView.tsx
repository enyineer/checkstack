import { Compass } from "lucide-react";
import { DropdownMenuItem } from "@checkstack/ui";
import type { ChapterCardData } from "./view-types";

/**
 * "Open the tour" in the account menu's Help group: one entry that opens the
 * tour panel, which lists the chapters itself. Counts the chapters that are
 * new for the person. Rendered inside the user menu, so it closes the menu.
 */
export function TourHelpMenuSectionView({
  chapters,
  onOpenAll,
}: {
  chapters: readonly ChapterCardData[];
  onOpenAll: () => void;
}): React.ReactElement {
  const newCount = chapters.filter((chapter) => chapter.state === "new").length;
  return (
    <DropdownMenuItem
      icon={<Compass className="h-4 w-4" />}
      description={newCount > 0 ? `${newCount} new for you` : undefined}
      onClick={onOpenAll}
    >
      Open the tour
    </DropdownMenuItem>
  );
}
