import React from "react";
import { Link } from "react-router";
import { formatDistanceToNow } from "date-fns";
import { LayoutDashboard, Pin, PinOff } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import { dashboardsRoutes, type DashboardSummary } from "@checkstack/dashboards-common";
import { Badge, Button, Tooltip, cn, usePerformance } from "@checkstack/ui";

/** Pin / unpin a dashboard to the viewer's Home, from its tile. */
export interface DashboardCardPin {
  pinned: boolean;
  onToggle: () => void;
}

/** A dashboard tile for list pages, with an optional Home pin toggle. */
export const DashboardCard: React.FC<{
  dashboard: DashboardSummary;
  pin?: DashboardCardPin;
}> = ({ dashboard, pin }) => {
  const { isLowPower } = usePerformance();
  const label = pin?.pinned ? "Unpin from home" : "Pin to home";
  return (
    <div className="relative">
    <Link
      to={resolveRoute(dashboardsRoutes.routes.view, { dashboardId: dashboard.id })}
      className={cn(
        "group flex h-full flex-col gap-2 rounded-lg border border-border bg-card p-4 no-underline hover:border-border-strong hover:bg-hover",
        pin && "pr-12",
        !isLowPower && "transition-colors",
      )}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 rounded-md bg-surface-inset p-1.5 text-muted-foreground">
          <LayoutDashboard className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-foreground group-hover:underline">
            {dashboard.title}
          </p>
          {dashboard.description && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{dashboard.description}</p>
          )}
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>
          {dashboard.panelCount} {dashboard.panelCount === 1 ? "panel" : "panels"}
        </span>
        <span aria-hidden>·</span>
        <span>updated {formatDistanceToNow(new Date(dashboard.updatedAt), { addSuffix: true })}</span>
        {dashboard.tags.map((tag) => (
          <Badge key={tag} variant="secondary" className="px-1.5 py-0 text-[10px]">
            {tag}
          </Badge>
        ))}
      </div>
    </Link>
    {pin && (
      <Tooltip content={label}>
        <Button
          variant="ghost"
          size="icon"
          className={cn("absolute right-2 top-2", pin.pinned && "text-primary")}
          aria-label={`${label}: ${dashboard.title}`}
          aria-pressed={pin.pinned}
          onClick={pin.onToggle}
        >
          {pin.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
        </Button>
      </Tooltip>
    )}
    </div>
  );
};
