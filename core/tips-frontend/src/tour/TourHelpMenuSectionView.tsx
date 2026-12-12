import { Compass } from "lucide-react";
import { DropdownMenuItem } from "@checkstack/ui";
/**
 * "Open the tour" in the account menu's Help group: one entry that opens the
 * tour panel, which lists the chapters itself. `newCount` is what is NEW for
 * the person since their baseline (`computeNewForYou`), never "every chapter
 * not done yet": on day one nothing is new, so a brand-new user saw "20 new
 * for you" (UX re-check N7). Rendered inside the user menu, so it closes it.
 */
export function TourHelpMenuSectionView({
  newCount,
  onOpenAll,
}: {
  newCount: number;
  onOpenAll: () => void;
}): React.ReactElement {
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
