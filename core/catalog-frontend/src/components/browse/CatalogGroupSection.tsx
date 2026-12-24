import React from "react";
import { countLabel, type StatusKind } from "@checkstack/common";
import { Disclosure, Panel, StatusBadge, cn } from "@checkstack/ui";
import { FolderTree, Layers } from "lucide-react";
import { FollowButton } from "@checkstack/notification-frontend";
import { catalogGroupTarget } from "@checkstack/catalog-common";
import type { GroupSection } from "./filterEntities.logic";
import type { GroupHealthRollup } from "./healthRollup.logic";
import type { Density } from "./browseState.logic";
import { CatalogSystemRow } from "./CatalogSystemRow";
import { sortSystemsWorstFirst } from "../systems/systemsTable.logic";

export interface CatalogGroupSectionProps {
  section: GroupSection;
  density: Density;
  onToggle: (id: string, open: boolean) => void;
  /** Each system's own status; omitted while no health source reported. */
  statusBySystemId?: ReadonlyMap<string, StatusKind>;
  /** Whether a search or filter is narrowing the list (wording of the empty row). */
  filtersActive?: boolean;
}

/**
 * Group health rollup, derived from the status DATA (`section.rollup`), not
 * from rendered badges. Renders nothing when no health source reported data
 * (`hasData` false) so the header falls back to the count alone. A Porcelain
 * `StatusBadge` (glyph shape + word), so it never relies on color alone.
 */
const HealthRollupBadge: React.FC<{ rollup: GroupHealthRollup }> = ({
  rollup,
}) => {
  if (!rollup.hasData) return null;

  if (rollup.allHealthy) {
    return <StatusBadge status="up" label="All healthy" size="sm" />;
  }

  if (rollup.unhealthy > 0) {
    return (
      <StatusBadge
        status="down"
        label={`${rollup.unhealthy} down${
          rollup.degraded > 0 ? `, ${rollup.degraded} degraded` : ""
        }`}
        size="sm"
      />
    );
  }

  if (rollup.degraded > 0) {
    return (
      <StatusBadge
        status="degraded"
        label={`${rollup.degraded} degraded`}
        size="sm"
      />
    );
  }

  // Has some data but no degraded/unhealthy and not all-healthy (mixed
  // healthy + unknown) - no rollup badge, the count-only header is the honest signal.
  return null;
};

/**
 * One collapsible group (or the synthetic "Ungrouped") section. The header is
 * a real `<button>` with `aria-expanded` so keyboard + screen reader users can
 * toggle it. We intentionally do NOT set `aria-controls`: the body is unmounted
 * when collapsed (`{section.open && <CardContent…>}`), so a referenced id would
 * dangle; `aria-expanded` alone is the correct contract for a custom disclosure
 * whose controlled region is removed from the DOM. The header shows a member
 * count and, when a `CatalogBrowseHealthSlot` filler reported data, a health
 * rollup `Badge` derived from that DATA (not from rendered per-system badges).
 *
 * Collapsed sections render only their header — not their member rows — so the
 * mounted-node count stays bounded even with hundreds of systems (plan §3.4).
 */
export const CatalogGroupSection: React.FC<CatalogGroupSectionProps> = ({
  section,
  density,
  onToggle,
  statusBySystemId,
  filtersActive = false,
}) => {
  const Icon = section.isUngrouped ? Layers : FolderTree;

  // Follow buttons hide themselves for guests. The group-level button needs a
  // real group: the synthetic "Ungrouped" bucket has nothing to follow.
  const canFollowGroup = !section.isUngrouped;

  const systemCount = countLabel({ count: section.totalCount, singular: "system" });

  return (
    <Panel padding="none" className="relative overflow-hidden">
      <Disclosure
        variant="row"
        open={section.open}
        onOpenChange={(open) => onToggle(section.id, open)}
        trailing={
          canFollowGroup ? (
            <FollowButton
              target={catalogGroupTarget}
              resourceKey={section.id}
              label={section.name}
              compact
            />
          ) : undefined
        }
        label={
          <span className="flex min-w-0 flex-1 items-center gap-3 py-1">
          <Icon
            className="h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold text-foreground">
              {section.name}
            </span>
            {/* The count and the rollup sit under the title on phone so the
                title keeps the width; from `sm` up they are inline. */}
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 sm:hidden">
              <span className="numeric text-sm text-muted-foreground">{systemCount}</span>
              <HealthRollupBadge rollup={section.rollup} />
            </span>
          </span>
          <span className="hidden sm:inline-flex">
            <HealthRollupBadge rollup={section.rollup} />
          </span>
          <span className="numeric hidden shrink-0 text-sm text-muted-foreground sm:inline">
            {systemCount}
          </span>
          </span>
        }
      >
        <div
          className={cn(
            "px-4 pb-4 pl-5",
            density === "compact" ? "space-y-0.5" : "space-y-1",
          )}
        >
          {section.systems.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              {filtersActive
                ? "No systems in this group match the current filters."
                : "No systems in this group yet."}
            </p>
          ) : (
            sortSystemsWorstFirst({ systems: section.systems, statusBySystemId }).map((system) => (
              <CatalogSystemRow
                key={system.id}
                system={system}
                density={density}
                status={statusBySystemId?.get(system.id)}
              />
            ))
          )}
        </div>
      </Disclosure>
    </Panel>
  );
};
