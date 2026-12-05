import React, { useMemo } from "react";
import { Activity } from "lucide-react";
import {
  collectSeries,
  reduceSeries,
  toDashboardStatus,
  type DashboardStatus,
  type DataFrame,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import { cn } from "@checkstack/ui";
import { STATUS_CSS, STATUS_LABEL } from "../lib/palette";
import { StatusOptionsSchema, parseOptions } from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";

interface StatusItem {
  key: string;
  label: string;
  status: DashboardStatus;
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
      });
    }
  }
  for (const s of collectSeries({ frames })) {
    const last = reduceSeries({ points: s.points, reducer: "last" });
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
export const StatusViz: React.FC<VisualizationProps> = ({ frames, options: raw, width }) => {
  const options = parseOptions({ schema: StatusOptionsSchema, options: raw });
  const items = useMemo(() => {
    const all = toStatusItems({ frames }).toSorted((a, b) => SEVERITY[a.status] - SEVERITY[b.status]);
    return options.problemsOnly ? all.filter((i) => i.status !== "healthy") : all;
  }, [frames, options.problemsOnly]);

  if (items.length === 0) {
    return (
      <PanelMessage
        icon={<Activity className="h-6 w-6" />}
        title={options.problemsOnly ? "All clear" : "No status data"}
        description={
          options.problemsOnly
            ? "Nothing needs attention."
            : "Use a data source that returns a status column (e.g. health check status)."
        }
      />
    );
  }

  if (options.layout === "list") {
    return (
      <div className="h-full w-full overflow-auto">
        {items.map((item) => (
          <div
            key={item.key}
            className="flex items-center gap-2 border-b border-border/50 px-1 py-1.5 last:border-0"
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STATUS_CSS[item.status] }} />
            <span className="min-w-0 flex-1 truncate text-sm">{item.label}</span>
            <span className="text-xs font-medium" style={{ color: STATUS_CSS[item.status] }}>
              {STATUS_LABEL[item.status]}
            </span>
          </div>
        ))}
      </div>
    );
  }

  const minTile = width < 300 ? 110 : 140;
  return (
    <div
      className="grid h-full w-full auto-rows-fr gap-2 overflow-auto"
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${minTile}px, 1fr))` }}
    >
      {items.map((item) => (
        <div
          key={item.key}
          className={cn(
            "flex min-h-14 flex-col justify-between rounded-md border-l-4 bg-surface-inset px-3 py-2",
          )}
          style={{ borderLeftColor: STATUS_CSS[item.status] }}
        >
          <span className="truncate text-sm font-medium text-foreground" title={item.label}>
            {item.label}
          </span>
          <span className="text-xs font-semibold" style={{ color: STATUS_CSS[item.status] }}>
            {STATUS_LABEL[item.status]}
          </span>
        </div>
      ))}
    </div>
  );
};
