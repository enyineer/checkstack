import React from "react";
import {
  RowActions,
  RowAction,
  RowActionMenu,
  formatRelativeTime,
  NoValue,
} from "@checkstack/ui";
import {
  satelliteTarget,
  type SatelliteWithStatus,
} from "@checkstack/satellite-common";
import { FollowButton } from "@checkstack/notification-frontend";
import { KeyRound, MapPin, Pencil, Trash} from "lucide-react";
import { GitOpsSourceBadge } from "@checkstack/gitops-frontend";
import type { ProvenanceLock } from "@checkstack/gitops-frontend";
import { SatelliteStatusBadge } from "./SatelliteStatusBadge";
import { StrategyReadinessList } from "./StrategyReadinessList";
import { CapabilityBadges } from "./CapabilityBadges";

export interface SatelliteMobileCardProps {
  satellite: SatelliteWithStatus;
  lock: ProvenanceLock;
  /** Omit all three for a read-only viewer: the action row is not rendered. */
  onEdit?: (satellite: SatelliteWithStatus) => void;
  onRotate?: (satellite: SatelliteWithStatus) => void;
  onDelete?: (satellite: SatelliteWithStatus) => void;
}

/**
 * Mobile roster card (Porcelain: a flat card): a name-led hierarchy with the
 * status as a glyph + word (never the id: ids are not row content), and labeled micro-stats
 * (region, version, last seen). The ghost
 * action row keeps its titles, aria-labels, handlers, and GitOps lock disabling
 * verbatim.
 */
export const SatelliteMobileCard: React.FC<SatelliteMobileCardProps> = ({
  satellite,
  lock,
  onEdit,
  onRotate,
  onDelete,
}) => {
  const lastSeen = formatRelativeTime(satellite.lastHeartbeatAt);

  return (
    <div className="flex flex-col rounded-lg border border-border bg-card p-[var(--d-pad)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {lock.isLocked && lock.provenance && (
            <GitOpsSourceBadge provenance={lock.provenance} />
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">
              {satellite.name}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <SatelliteStatusBadge status={satellite.status} />
          <FollowButton
            target={satelliteTarget}
            resourceKey={satellite.id}
            label={satellite.name}
            compact
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span
          className="flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap"
          title={satellite.region}
        >
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="truncate">{satellite.region}</span>
        </span>
        <span className="tabular-nums font-mono">
          {satellite.version ?? <NoValue />}
        </span>
        {lastSeen && <span>Last seen {lastSeen}</span>}
      </div>

      {satellite.capabilities.length > 0 && (
        <CapabilityBadges
          capabilities={satellite.capabilities}
          className="mt-3"
          showEmpty={false}
        />
      )}

      <StrategyReadinessList
        strategyReadiness={satellite.strategyReadiness}
        className="mt-3"
      />

      {onEdit && onRotate && onDelete && (
      <RowActions className="mt-3">
        <RowAction
          icon={Pencil}
          label={`Edit ${satellite.name}`}
          disabled={lock.isLocked}
          title={lock.isLocked ? "Managed by GitOps" : "Edit satellite"}
          onClick={() => onEdit(satellite)}
        />
        <RowActionMenu
          label={`More actions for ${satellite.name}`}
          items={[
            {
              label: "Rotate token",
              icon: KeyRound,
              onClick: () => onRotate(satellite),
            },
            {
              label: "Delete satellite",
              icon: Trash,
              tone: "danger",
              disabled: lock.isLocked,
              onClick: () => onDelete(satellite),
            },
          ]}
        />
      </RowActions>
      )}
    </div>
  );
};
