import React from "react";
import { Link } from "react-router";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  catalogRoutes,
  catalogSystemTarget,
  SystemStateBadgesSlot,
  type System,
} from "@checkstack/catalog-common";
import { FollowButton } from "@checkstack/notification-frontend";
import { cn } from "@checkstack/ui";
import { ChevronRight } from "lucide-react";
import type { Density } from "./browseState.logic";

export interface CatalogSystemRowProps {
  system: System;
  density: Density;
}

/**
 * One browse row for a single system: name (links to the system detail page),
 * the `SystemStateBadgesSlot` (health/maintenance/incident badges contributed
 * by other plugins — exactly the decoupled mechanism `SystemDetailPage` uses),
 * a density-aware description, and - for signed-in users - a compact Follow
 * button so a system can be followed right from the catalog. Its state comes
 * from the server, so a follow inherited from a group shows here too
 * ("Following via <group>"). Compact
 * density drops the inline description to a `title` tooltip and tightens
 * spacing.
 *
 * The Follow button (a popover trigger) sits OUTSIDE the row's `<Link>` as a
 * sibling: nesting interactive controls inside an anchor is invalid and would
 * let clicks navigate to the detail page. The visual row shell (border, hover,
 * background) lives on the flex container so the button shares the row's
 * hover affordance. The page wraps the rows in a `FollowStatesProvider`, so
 * rows issue no per-row request.
 */
export const CatalogSystemRow: React.FC<CatalogSystemRowProps> = ({
  system,
  density,
}) => {
  const isCompact = density === "compact";
  const description = system.description?.trim();

  return (
    <div
      className={cn(
        "group flex items-center rounded-md border border-transparent pr-1.5 transition-colors hover:border-border hover:bg-hover",
      )}
    >
      <Link
        to={resolveRoute(catalogRoutes.routes.systemDetail, {
          systemId: system.id,
        })}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 px-3",
          isCompact ? "py-1.5" : "py-2.5",
        )}
        title={isCompact && description ? description : undefined}
      >
        <div className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">
            {system.name}
          </span>
          {!isCompact && description && (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {/* Fixed-width status lane so the badge slot aligns down the list rather
            than floating ragged-right. */}
        <div className="flex min-w-[2rem] shrink-0 items-center justify-end gap-1">
          <ExtensionSlot slot={SystemStateBadgesSlot} context={{ system }} />
        </div>
        <ChevronRight
          className="h-4 w-4 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-foreground"
          aria-hidden="true"
        />
      </Link>
      <div className="shrink-0 pl-1">
        <FollowButton
          target={catalogSystemTarget}
          resourceKey={system.id}
          label={system.name}
          compact
        />
      </div>
    </div>
  );
};
