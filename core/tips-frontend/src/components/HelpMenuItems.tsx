import { BookOpen } from "lucide-react";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@checkstack/ui";
import { TourErrorBoundary } from "../tour/TourErrorBoundary";
import { TourHelpMenuSection } from "../tour/TourHelpMenuSection";

/**
 * The Help group of the account menu (`UserMenuItemsSlot`): open the tour and
 * the user guide. Everything else lives on its own page: the tour panel lists
 * the chapters, and Settings > Appearance > Tips shows dismissed tips again
 * and explains the lightbulb and tooltip conventions.
 *
 * Rendered inside `UserMenu`'s `MenuCloseContext`, so `DropdownMenuItem` closes
 * the surface on click. Receives the slot's `UserMenuItemsContext`, which it
 * does not need.
 */
export const HelpMenuItems = () => (
  <>
    <DropdownMenuSeparator />
    <DropdownMenuLabel>Help</DropdownMenuLabel>
    <TourErrorBoundary label="help menu">
      <TourHelpMenuSection />
    </TourErrorBoundary>
    <DropdownMenuItem
      icon={<BookOpen className="h-4 w-4" />}
      onClick={() => {
        globalThis.open(
          docsPath({ slug: APP_DOC_SLUGS.userGuideHome }),
          "_blank",
          "noopener,noreferrer",
        );
      }}
    >
      Documentation
    </DropdownMenuItem>
    <DropdownMenuSeparator />
  </>
);
