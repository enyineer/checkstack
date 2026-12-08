import React from "react";
import { StatusBadge, cn, usePerformance } from "@checkstack/ui";
import { ChevronDown, FolderTree, Layers } from "lucide-react";
import { useApi } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { NotificationSubscriptionsManager } from "@checkstack/notification-frontend";
import { catalogGroupTarget } from "@checkstack/catalog-common";
import type { GroupSection } from "./filterEntities.logic";
import type { GroupHealthRollup } from "./healthRollup.logic";
import type { Density } from "./browseState.logic";
import { CatalogSystemRow } from "./CatalogSystemRow";

export interface CatalogGroupSectionProps {
  section: GroupSection;
  density: Density;
  onToggle: (id: string, open: boolean) => void;
}

/**
 * Group health rollup, derived from the status DATA (`section.rollup`), not
 * from rendered badges. Renders nothing when no health source reported data
 * (`hasData` false) so the header falls back to the count alone. A Porcelain
 * `StatusBadge` (glyph shape + word), so it never relies on colour alone.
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
}) => {
  const { isLowPower } = usePerformance();
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const Icon = section.isUngrouped ? Layers : FolderTree;

  // Read the session once per section (not once per row). Signed-in users get
  // a per-system bell on every row; the group-level bell additionally
  // requires a real group (the synthetic "Ungrouped" bucket has no group
  // resource to subscribe to).
  const hasSession = !!session;
  const canSubscribeGroup = !section.isUngrouped && hasSession;

  return (
    <div className="relative overflow-hidden rounded-[var(--d-card-r)] border border-border bg-card">
      <div className="flex items-center pl-1">
        <button
          type="button"
          onClick={() => onToggle(section.id, !section.open)}
          aria-expanded={section.open}
          className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-inset focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground",
              !isLowPower && "transition-transform",
              section.open ? "rotate-0" : "-rotate-90",
            )}
            aria-hidden="true"
          />
          <Icon
            className="h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate font-semibold text-foreground">
            {section.name}
          </span>
          <HealthRollupBadge rollup={section.rollup} />
          {/* Number-led hero: the member count is the group's headline figure. */}
          <span className="flex shrink-0 flex-col items-end leading-none">
            <span className="font-mono text-2xl font-bold leading-none numeric text-foreground">
              {section.totalCount}
            </span>
            <span className="mt-0.5 text-xs text-muted-foreground">
              {section.totalCount === 1 ? "system" : "systems"}
            </span>
          </span>
        </button>
        {canSubscribeGroup && (
          <div className="shrink-0 pr-2 pl-1">
            <NotificationSubscriptionsManager
              target={catalogGroupTarget}
              resource={{ groupId: section.id, groupName: section.name }}
              triggerClassName="h-8 w-8"
            />
          </div>
        )}
      </div>

      {section.open && (
        <div
          className={cn(
            "px-4 pb-4 pl-5",
            density === "compact" ? "space-y-0.5" : "space-y-1",
          )}
        >
          {section.systems.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              No systems match the current filters.
            </p>
          ) : (
            section.systems.map((system) => (
              <CatalogSystemRow
                key={system.id}
                system={system}
                density={density}
                canSubscribe={hasSession}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};
