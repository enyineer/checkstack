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
import type { StatusKind } from "@checkstack/common";
import { StatusBadge, cn, touchTargetHeight } from "@checkstack/ui";
import { ChevronRight } from "lucide-react";
import type { Density } from "./browseState.logic";

export interface CatalogSystemRowProps {
  system: System;
  density: Density;
  /**
   * The system's own status (health plus issue verdict, the same value the
   * Systems table shows). Omitted when no health source reported, so the row
   * never invents a status.
   */
  status?: StatusKind;
}

/**
 * One browse row for a single system: name (links to the system detail page),
 * the `SystemStateBadgesSlot` (health/maintenance/incident badges contributed
 * by other plugins — exactly the decoupled mechanism `SystemDetailPage` uses),
 * a density-aware description, and - for signed-in users - a compact Follow
 * button so a system can be followed right from the catalog. Its state comes
 * from the server, so a follow inherited from a group shows here too
 * (the menu names the group). Compact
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
  status,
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
          touchTargetHeight,
          isCompact ? "py-1.5" : "py-2.5",
        )}
        title={isCompact && description ? description : undefined}
      >
        {/* Phone: name on its own line, the status and signals wrap below it so
            the name is never squeezed out. From `sm` up it is one row. */}
        <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <div className="min-w-0 sm:flex-1">
            <span className="flex items-center gap-2">
              {status !== undefined && (
                <StatusBadge status={status} size="sm" />
              )}
              <span className="min-w-0 truncate text-sm font-semibold text-foreground">
                {system.name}
              </span>
            </span>
            {!isCompact && description && (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1 sm:min-w-[2rem] sm:shrink-0 sm:justify-end">
            <ExtensionSlot
              slot={SystemStateBadgesSlot}
              context={{
                system,
                resolvedStatus: status,
                statusShown: status !== undefined,
              }}
            />
          </div>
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
