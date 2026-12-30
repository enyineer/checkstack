import React, { useMemo } from "react";
import { Activity } from "lucide-react";
import {
  collectSeries,
  dashboardStatusToKind,
  reduceSeries,
  toDashboardStatus,
  type DashboardStatus,
  type DataFrame,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import { cn, Panel, StatusBadge } from "@checkstack/ui";
import { StatusOptionsSchema, parseOptions } from "../lib/viz-options";
import { statusLabel } from "./status-label.logic";
import { PanelMessage } from "../components/option-fields";

interface StatusItem {
  key: string;
  label: string;
  status: DashboardStatus;
  /** The row's own word for the status ("SLO missed"). */
  statusLabel?: string;
  detail?: string;
}

const SEVERITY: Record<DashboardStatus, number> = {
  unhealthy: 0,
  degraded: 1,
  maintenance: 2,
  unknown: 3,
  healthy: 4,
};

/**
 * Status items from frames: table rows use the first `status` column and the
 * first string column as label; series become healthy/unhealthy by their last
 * value (non-zero = unhealthy), which suits "error count" style queries.
 */
export function toStatusItems({ frames }: { frames: DataFrame[] }): StatusItem[] {
  const items: StatusItem[] = [];
  for (const frame of frames) {
    if (frame.kind !== "table") continue;
    const statusCol = frame.columns.find((c) => c.type === "status");
    const labelCol = frame.columns.find((c) => c.type === "string" && c.key !== statusCol?.key);
    if (!statusCol) continue;
    for (const [i, row] of frame.rows.entries()) {
      const raw = row[statusCol.key];
      items.push({
        key: `${items.length}-${i}`,
        label: labelCol ? String(row[labelCol.key] ?? "") : `Row ${i + 1}`,
        status: toDashboardStatus(typeof raw === "string" ? raw : null),
        statusLabel: statusLabel({ column: statusCol, row }),
      });
    }
  }
  for (const s of collectSeries({ frames })) {
    const last = reduceSeries({ series: s, reducer: "last" });
    items.push({
      key: s.id,
      label: s.name,
      status: last === null ? "unknown" : last > 0 ? "unhealthy" : "healthy",
      detail: last === null ? undefined : String(last),
    });
  }
  return items;
}

/** Health tiles (grid) or rows (list), worst first. */
export const StatusViz: React.FC<VisualizationProps> = ({ frames, options: raw, width, height }) => {
  const options = parseOptions({ schema: StatusOptionsSchema, options: raw });
  const all = useMemo(
    () => toStatusItems({ frames }).toSorted((a, b) => SEVERITY[a.status] - SEVERITY[b.status]),
    [frames],
  );
  const items = options.problemsOnly ? all.filter((i) => i.status !== "healthy") : all;

  if (items.length === 0) {
    // "All clear" only when something was checked: no data is not healthy.
    const allClear = all.length > 0;
    return (
      <PanelMessage
        icon={<Activity className="h-6 w-6" />}
        title={allClear ? "All clear" : "No status data"}
        description={
          allClear
            ? "Nothing needs attention."
            : "Use a data source that returns a status column (e.g. health check status)."
        }
      />
    );
  }

  if (options.layout === "list") {
    return (
      <div className="h-full min-h-0 w-full overflow-auto">
        {items.map((item) => (
          <div
            key={item.key}
            className="flex items-center gap-2 border-b border-border/50 px-1 py-1.5 last:border-0"
          >
            <span className="min-w-0 flex-1 truncate text-sm" title={item.label}>{item.label}</span>
            <StatusBadge status={dashboardStatusToKind({ status: item.status })} label={item.statusLabel} size="sm" />
          </div>
        ))}
      </div>
    );
  }

  const minTile = width < 300 ? 110 : 140;
  // Few checks in a large panel: write large, it is read from across the room.
  const columns = Math.max(1, Math.floor((width + 8) / (minTile + 8)));
  const large =
    width / Math.min(columns, items.length) >= 170 &&
    height / Math.ceil(items.length / columns) >= 110;
  return (
    <div
      className="grid h-full min-h-0 w-full auto-rows-fr gap-2 overflow-auto"
      style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${minTile}px, 1fr))` }}
    >
      {items.map((item) => (
        <Panel
          surface="inset"
          key={item.key}
          className="flex min-h-14 flex-col justify-between px-3 py-2"
        >
          <span
            className={cn("truncate font-medium text-foreground", large ? "text-lg" : "text-sm")}
            title={item.label}
          >
            {item.label}
          </span>
          <StatusBadge status={dashboardStatusToKind({ status: item.status })} label={item.statusLabel} size={large ? "md" : "sm"} />
        </Panel>
      ))}
    </div>
  );
};
